import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import {
  ownerCostLimitStatus,
  reachedWindowOf,
} from "../cost-limit/cost-limit-status.ts";
import type { WindowStatus } from "../cost-limit/cost-limit-status.ts";
import { costLimitReachedText } from "../cost-limit/cost-limit-text.ts";
import { fileNoticesOf, withFileNotices } from "../file/file-notices.ts";
import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import { Schedules } from "../schedule/schedules.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import {
  burstInputs,
  linkBurst,
  newestEventOf,
  trustLevelOfBurst,
  turnEventOf,
} from "./burst.ts";
import type { Burst } from "./burst.ts";
import { fail, send } from "./delivery.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import type { TurnModelTask } from "./storage-values.ts";
import { replied } from "./stored-turn.ts";
import { sendFailureOf } from "./turn-failure.ts";
import { mainConversation } from "./turn-session.ts";

export const reachedCostLimit = Effect.fnUntraced(function* reachedCostLimit(
  behavior: BehaviorConfig
) {
  return reachedWindowOf(yield* ownerCostLimitStatus(behavior));
});

interface ReachedRecord {
  readonly ownerId: OwnerId;
  readonly eventId: string;
  readonly status: WindowStatus;
  readonly turnKind: TurnModelTask;
}

const limitOf = ({ limit }: WindowStatus) =>
  limit === "unlimited" ? 0 : limit;

export const recordCostLimitReached = Effect.fnUntraced(
  function* recordCostLimitReached({
    ownerId,
    eventId,
    status,
    turnKind,
  }: ReachedRecord) {
    const journal = yield* Journal;
    const metrics = yield* OperatorMetrics;
    const recorded = yield* journal.readForEvent(eventId);
    if (
      recorded.some((entry) => entry.record._tag === "OwnerCostLimitReached")
    ) {
      return;
    }
    yield* journal.append({
      _tag: "OwnerCostLimitReached",
      eventId,
      window: status.window,
      limitUsd: limitOf(status),
      spentUsd: status.spentUsd,
      turnKind,
    });
    yield* metrics.record({
      kind: "owner_cost_limit",
      ownerId,
      eventId,
      result: "reached",
      latencyMillis: 0,
    });
  }
);

interface RefusedReply {
  readonly ownerId: OwnerId;
  readonly burst: Burst;
  readonly status: WindowStatus;
}

export const refuseReplyAtCostLimit = Effect.fnUntraced(
  function* refuseReplyAtCostLimit({ ownerId, burst, status }: RefusedReply) {
    const inbox = yield* Inbox;
    const event = turnEventOf(burst);
    const text = withFileNotices(
      costLimitReachedText(status),
      fileNoticesOf(burst)
    );

    yield* linkBurst(burst);
    yield* recordCostLimitReached({
      ownerId,
      eventId: event.eventId,
      status,
      turnKind: "reply",
    });
    const delivery = yield* send(event, text, newestEventOf(burst));
    if (delivery._tag === "Failed") {
      yield* fail(event, "reply", sendFailureOf(delivery));
      return;
    }
    yield* mainConversation.commit({
      eventId: event.eventId,
      inputs: burstInputs(burst),
      steps: [],
      ending: replied(text),
      trustLevel: trustLevelOfBurst(burst),
      ownTrustLevel: trustLevelOfBurst(burst),
    });
    yield* inbox.markDone([event]);
  }
);

interface SkippedBackgroundRun {
  readonly ownerId: OwnerId;
  readonly event: ScheduleFiredEvent;
  readonly status: WindowStatus;
}

export const skipProactiveRunAtCostLimit = Effect.fnUntraced(
  function* skipProactiveRunAtCostLimit({
    ownerId,
    event,
    status,
  }: SkippedBackgroundRun) {
    const inbox = yield* Inbox;
    const schedules = yield* Schedules;

    yield* recordCostLimitReached({
      ownerId,
      eventId: event.eventId,
      status,
      turnKind: "proactive",
    });
    yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
    yield* inbox.markDone([event]);
    return "cost_limit" as const;
  }
);
