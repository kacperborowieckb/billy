import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import {
  ownerCostLimitStatus,
  isWarnable,
} from "../cost-limit/cost-limit-status.ts";
import type { WindowStatus } from "../cost-limit/cost-limit-status.ts";
import { costLimitWarningText } from "../cost-limit/cost-limit-text.ts";
import { OwnerCostLimits } from "../cost-limit/owner-cost-limits.ts";
import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import { deliveryStateOf, send } from "./delivery.ts";
import type { OwnerMessageEvent } from "./inbox.ts";

interface CostWarning {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly turnEventId: string;
  readonly replyTo: OwnerMessageEvent;
}

const warnAbout = Effect.fnUntraced(function* warnAbout(
  { ownerId, turnEventId, replyTo }: CostWarning,
  status: WindowStatus
) {
  const limits = yield* OwnerCostLimits;
  const journal = yield* Journal;
  const metrics = yield* OperatorMetrics;
  const warningEvent = {
    ...replyTo,
    eventId: `cost-limit-warning:${status.window}:${status.windowStart}`,
  };
  const earlier = yield* deliveryStateOf(warningEvent.eventId);
  if (earlier._tag !== "Sent") {
    const delivery = yield* send(
      warningEvent,
      costLimitWarningText(status),
      replyTo
    );
    if (delivery._tag === "Failed") {
      return;
    }
  }
  yield* limits.markWarned(status.window, status.windowStart);
  yield* journal.append({
    _tag: "OwnerCostLimitWarned",
    eventId: turnEventId,
    window: status.window,
    limitUsd: typeof status.limit === "number" ? status.limit : 0,
    spentUsd: status.spentUsd,
  });
  yield* metrics.record({
    kind: "owner_cost_limit",
    ownerId,
    eventId: turnEventId,
    result: "warned",
    latencyMillis: 0,
  });
});

const warnOnce = Effect.fnUntraced(function* warnOnce(warning: CostWarning) {
  const warnable = (yield* ownerCostLimitStatus(warning.behavior)).filter(
    (status) => isWarnable(status, warning.behavior.ownerCostLimitWarningShare)
  );
  for (const status of warnable) {
    yield* warnAbout(warning, status);
  }
});

export const warnWhenCloseToCostLimit = (warning: CostWarning) =>
  warnOnce(warning).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The cost limit warning was not sent", cause)
    )
  );
