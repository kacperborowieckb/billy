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
import { send } from "./delivery.ts";
import type { OwnerMessageEvent } from "./inbox.ts";

const shareUsedOf = ({ spentUsd, limit }: WindowStatus) =>
  typeof limit === "number" && limit > 0
    ? spentUsd / limit
    : Number.POSITIVE_INFINITY;

interface CostWarning {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly turnEventId: string;
  readonly replyTo: OwnerMessageEvent;
}

const warnOnce = Effect.fnUntraced(function* warnOnce({
  ownerId,
  behavior,
  turnEventId,
  replyTo,
}: CostWarning) {
  const limits = yield* OwnerCostLimits;
  const journal = yield* Journal;
  const metrics = yield* OperatorMetrics;
  const warnable = (yield* ownerCostLimitStatus(behavior)).filter((status) =>
    isWarnable(status, behavior.ownerCostLimitWarningShare)
  );
  const [fullest] = warnable.toSorted(
    (left, right) => shareUsedOf(right) - shareUsedOf(left)
  );
  if (fullest === undefined) {
    return;
  }
  for (const status of warnable) {
    yield* limits.markWarned(status.window, status.windowStart);
  }
  yield* journal.append({
    _tag: "OwnerCostLimitWarned",
    eventId: turnEventId,
    window: fullest.window,
    limitUsd: typeof fullest.limit === "number" ? fullest.limit : 0,
    spentUsd: fullest.spentUsd,
  });
  yield* metrics.record({
    kind: "owner_cost_limit",
    ownerId,
    eventId: turnEventId,
    result: "warned",
    latencyMillis: 0,
  });
  yield* send(
    { ...replyTo, eventId: `${turnEventId}:cost-limit-warning` },
    costLimitWarningText(fullest),
    replyTo
  );
});

export const warnWhenCloseToCostLimit = (warning: CostWarning) =>
  warnOnce(warning).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The cost limit warning was not sent", cause)
    )
  );
