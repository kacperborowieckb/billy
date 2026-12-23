import { Effect, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { isRunHeld } from "../own-work/own-work-state.ts";
import { activeBriefScheduleId } from "../schedule/brief.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { hasOwnerMessageAfter } from "./reminder-check-input.ts";
import { ReminderChecks } from "./reminder-checks.ts";

export type CheckedReminder =
  | { readonly _tag: "Plain" }
  | { readonly _tag: "Help"; readonly help: string }
  | {
      readonly _tag: "Skip";
      readonly checkId: string;
      readonly doneTurnEventId: string;
    };

export const plainReminder: CheckedReminder = { _tag: "Plain" };

export const checkedReminderOf = Effect.fnUntraced(function* checkedReminderOf(
  reminder: Schedule
): Effect.fn.Return<
  CheckedReminder,
  unknown,
  | Effect.Services<ReturnType<typeof hasOwnerMessageAfter>>
  | Effect.Services<ReturnType<typeof isRunHeld>>
  | Journal
  | ReminderChecks
  | Schedules
> {
  const checks = yield* ReminderChecks;
  const check = Option.getOrUndefined(yield* checks.outcomeFor(reminder));
  if (check === undefined) {
    return plainReminder;
  }
  const { checkId, help, turnEventId, ownerMessagesThrough } = check;
  if (help !== null) {
    return { _tag: "Help", help };
  }
  if (turnEventId === null || ownerMessagesThrough === null) {
    return plainReminder;
  }
  const brief = yield* activeBriefScheduleId({
    schedules: yield* Schedules,
    journal: yield* Journal,
  });
  return Option.isNone(brief) ||
    (yield* isRunHeld("billy")) ||
    (yield* hasOwnerMessageAfter(ownerMessagesThrough))
    ? plainReminder
    : { _tag: "Skip", checkId, doneTurnEventId: turnEventId };
});

export const checkedReminderOrPlain = (reminder: Schedule) =>
  checkedReminderOf(reminder).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The Reminder check was not read", cause).pipe(
        Effect.as(plainReminder)
      )
    )
  );
