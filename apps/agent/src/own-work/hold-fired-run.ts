import { DateTime, Effect, Option } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { deliveryStateOf } from "../personal-agent/delivery.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import type {
  ScheduleFiredEvent,
  TriggerFiredEvent,
} from "../personal-agent/inbox.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { QuietLooks } from "../quiet-look/quiet-looks.ts";
import {
  factsOfScheduleAction,
  factsOfTurn,
} from "../run-tools/facts-of-run.ts";
import type { RunStarter } from "../run-tools/run-facts.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { Triggers } from "../trigger/triggers.ts";
import { isRunHeld, isRunMissed } from "./own-work-state.ts";

export type FiredRunHold = "Runs" | "Waits" | "Skipped";

const hasStarted = Effect.fnUntraced(function* hasStarted(eventId: string) {
  const context = yield* (yield* TurnProgress).turnContextFor(eventId);
  return (
    context !== undefined || (yield* deliveryStateOf(eventId))._tag !== "Unsent"
  );
});

const holdOfRun = Effect.fnUntraced(function* holdOfRun(
  eventId: string,
  startedBy: RunStarter,
  dueAt: DateTime.Utc
) {
  if (!(yield* isRunMissed(startedBy, dueAt))) {
    return "Runs" as const;
  }
  if (!(yield* hasStarted(eventId))) {
    return "Skipped" as const;
  }
  return (yield* isRunHeld(startedBy)) ? ("Waits" as const) : ("Runs" as const);
});

const skipSchedule = Effect.fnUntraced(function* skipSchedule(
  event: ScheduleFiredEvent
) {
  const { database } = yield* AgentStorage;
  const inbox = yield* Inbox;
  const schedules = yield* Schedules;
  yield* database.transaction(() =>
    schedules
      .complete(event.scheduleId, event.dueAt, event.eventId)
      .pipe(Effect.andThen(inbox.markDone([event])))
  );
});

const endsItsStartedLook = Effect.fnUntraced(function* endsItsStartedLook(
  event: ScheduleFiredEvent,
  { action }: Schedule
) {
  return (
    action._tag === "QuietLook" &&
    Option.isSome(yield* (yield* QuietLooks).byEvent(event.eventId))
  );
});

export const holdFiredSchedule = Effect.fnUntraced(function* holdFiredSchedule(
  event: ScheduleFiredEvent,
  schedule: Schedule,
  isStillDue: boolean
): Effect.fn.Return<
  FiredRunHold,
  unknown,
  | AgentStorage
  | Effect.Services<ReturnType<typeof deliveryStateOf>>
  | Inbox
  | QuietLooks
  | Schedules
  | TurnProgress
> {
  const { startedBy } = factsOfScheduleAction[schedule.action._tag];
  if (!isStillDue) {
    return (yield* isRunHeld(startedBy)) ? "Waits" : "Runs";
  }
  if (yield* endsItsStartedLook(event, schedule)) {
    return "Runs";
  }
  const hold = yield* holdOfRun(
    event.eventId,
    startedBy,
    DateTime.makeUnsafe(event.dueAt)
  );
  if (hold === "Skipped") {
    yield* skipSchedule(event);
  }
  return hold;
});

export const holdFiredTrigger = Effect.fnUntraced(function* holdFiredTrigger(
  event: TriggerFiredEvent
): Effect.fn.Return<
  FiredRunHold,
  unknown,
  | AgentStorage
  | Effect.Services<ReturnType<typeof deliveryStateOf>>
  | Inbox
  | Triggers
  | TurnProgress
> {
  const fire = yield* (yield* Triggers).fireById(event.fireId);
  if (Option.isNone(fire)) {
    return "Runs";
  }
  const hold = yield* holdOfRun(
    event.eventId,
    factsOfTurn.trigger.startedBy,
    DateTime.makeUnsafe(fire.value.firedAt)
  );
  if (hold === "Skipped") {
    yield* (yield* Inbox).markDone([event]);
  }
  return hold;
});
