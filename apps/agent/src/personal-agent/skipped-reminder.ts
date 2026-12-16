import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import type { CheckedReminder } from "../reminder-check/checked-reminder.ts";
import { ReminderChecks } from "../reminder-check/reminder-checks.ts";
import { Schedules } from "../schedule/schedules.ts";
import { shortLocalTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import { AgentStorage } from "./agent-storage.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";

interface SkippedReminder {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly skip: Extract<CheckedReminder, { readonly _tag: "Skip" }>;
}

export const skipReminder = Effect.fnUntraced(function* skipReminder({
  ownerId,
  behavior,
  event,
  skip: { checkId, doneTurnEventId },
}: SkippedReminder) {
  const { database } = yield* AgentStorage;
  const checks = yield* ReminderChecks;
  const inbox = yield* Inbox;
  const journal = yield* Journal;
  const metrics = yield* OperatorMetrics;
  const schedules = yield* Schedules;
  const { eventId, scheduleId, dueAt } = event;
  const timeZone = (yield* ownerTimeZone(behavior)).pipe(
    Option.getOrElse(() => DateTime.zoneMakeOffset(0))
  );

  yield* database.transaction(() =>
    Effect.gen(function* skipReminderEffect() {
      yield* checks.recordSkipped(
        checkId,
        shortLocalTimeOf(DateTime.makeUnsafe(dueAt), timeZone)
      );
      yield* journal.append({
        _tag: "ReminderSkipped",
        eventId,
        scheduleId,
        doneTurnEventId,
      });
      yield* schedules.complete(scheduleId, dueAt, eventId);
      yield* inbox.markDone([event]);
    })
  );
  yield* metrics.record({
    kind: "reminder",
    ownerId,
    eventId,
    result: "skipped",
    failureKind: undefined,
    latencyMillis: 0,
  });
});
