import { DateTime } from "effect";

import { localClockTimeOf, localPeriodOf } from "../routine/routine-period.ts";
import type { Schedule } from "../schedule/schedule.ts";
import type { Schedules } from "../schedule/schedules.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import type { SnapshotReminder } from "./source-snapshot.ts";

export type ActiveSchedules = Pick<Schedules["Service"], "listActive">;

export const repeatedReminderDays = 62;

const dueTimesOf = (
  { nextDueAt, repeat }: Schedule,
  lastRepeat: DateTime.Utc
) => {
  const dueTimes = [nextDueAt];
  if (repeat === undefined) {
    return dueTimes;
  }
  let dueAt = nextOccurrence(repeat.rule, nextDueAt, repeat.timeZone);
  while (DateTime.isLessThanOrEqualTo(dueAt, lastRepeat)) {
    dueTimes.push(dueAt);
    dueAt = nextOccurrence(repeat.rule, dueAt, repeat.timeZone);
  }
  return dueTimes;
};

export const snapshotRemindersOf = (
  schedules: readonly Schedule[],
  { now, timeZone }: { now: DateTime.Utc; timeZone: DateTime.TimeZone }
): readonly SnapshotReminder[] => {
  const lastRepeat = DateTime.add(now, { days: repeatedReminderDays });
  return schedules
    .flatMap((schedule) => {
      const { action, scheduleId, repeat } = schedule;
      return action._tag === "SendText"
        ? dueTimesOf(schedule, lastRepeat).map((dueAt): SnapshotReminder => ({
            id: scheduleId,
            day: localPeriodOf(dueAt, timeZone),
            time: localClockTimeOf(dueAt, timeZone),
            dueAt: DateTime.formatIso(dueAt),
            text: action.text,
            repeats: repeat !== undefined,
            trustLevel: "owner",
          }))
        : [];
    })
    .toSorted(
      (first, second) =>
        first.dueAt.localeCompare(second.dueAt) ||
        first.id.localeCompare(second.id)
    );
};
