import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { QuietHours } from "../time/quiet-hours.ts";
import { quietLookSlots } from "./quiet-look-values.ts";
import type { QuietLookSlot } from "./quiet-look-values.ts";

const quietLookSourceId = "quiet-look";

const minutesPerDay = 24 * 60;

const minuteOfDay = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const clockTimeOf = (minute: number) =>
  [Math.floor(minute / 60), minute % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");

export const quietLookTimes = ({
  start,
  end,
}: QuietHours): readonly {
  readonly slot: QuietLookSlot;
  readonly time: string;
}[] => {
  const wakesAt = minuteOfDay(end);
  const awakeMinutes =
    (minuteOfDay(start) - wakesAt + minutesPerDay) % minutesPerDay;
  return quietLookSlots.map((slot, index) => ({
    slot,
    time: clockTimeOf(
      (wakesAt +
        Math.floor(
          (awakeMinutes * (2 * index + 1)) / (2 * quietLookSlots.length)
        )) %
        minutesPerDay
    ),
  }));
};

const looksAt = (
  { repeat }: Schedule,
  time: string,
  timeZone: DateTime.TimeZone
) =>
  repeat?.rule._tag === "Daily" &&
  repeat.rule.time === time &&
  DateTime.zoneToString(repeat.timeZone) === DateTime.zoneToString(timeZone);

const ensureQuietLookSchedules = Effect.fnUntraced(
  function* ensureQuietLookSchedules(behavior: BehaviorConfig) {
    const timeZone = yield* ownerTimeZone(behavior);
    const plans = yield* (yield* GoalPlans).list;
    if (
      Option.isNone(timeZone) ||
      !plans.some(({ state }) => state === "active")
    ) {
      return;
    }
    const schedules = yield* Schedules;
    const { quietHours } = yield* (yield* OwnerPreferences).quietHours(
      behavior.quietHours
    );
    const active = yield* schedules.listActive;
    const now = yield* DateTime.now;
    for (const { slot, time } of quietLookTimes(quietHours)) {
      const current = active.find(
        ({ action }) => action._tag === "QuietLook" && action.slot === slot
      );
      if (current === undefined || !looksAt(current, time, timeZone.value)) {
        const rule = { _tag: "Daily" as const, time };
        const due = {
          dueAt: nextOccurrence(rule, now, timeZone.value),
          repeat: { rule, timeZone: timeZone.value },
        };
        yield* current === undefined
          ? schedules.set({
              action: { _tag: "QuietLook", slot },
              setBy: "owner",
              ...due,
              sourceEventId: quietLookSourceId,
            })
          : schedules.change({
              scheduleId: current.scheduleId,
              eventId: quietLookSourceId,
              ...due,
            });
      }
    }
  }
);

export const ensureQuietLookSchedulesWithoutFailing = (
  behavior: BehaviorConfig
) =>
  ensureQuietLookSchedules(behavior).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The Schedules of the Quiet Looks were not set", cause)
    )
  );
