import { DateTime, Effect, Option } from "effect";

import { addDays, localPeriodOf } from "./routine-period.ts";
import type { Routines, StoredRoutine } from "./routines.ts";

export interface RoutineProgressServices {
  readonly routines: Pick<Routines["Service"], "weekProgress" | "dayStatesOf">;
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone>>;
}

export const shownDays = 14;

export const routineProgressOf = Effect.fnUntraced(function* routineProgressOf(
  { routines, ownerTimeZone }: RoutineProgressServices,
  routine: StoredRoutine
) {
  const timeZone = yield* ownerTimeZone;
  const [tracker] = routine.trackers;
  if (Option.isNone(timeZone) || tracker === undefined) {
    return {};
  }
  const today = localPeriodOf(yield* DateTime.now, timeZone.value);
  const ofToday = yield* routines.weekProgress(tracker.trackerId, today);
  const ofYesterday = yield* routines.weekProgress(
    tracker.trackerId,
    addDays(today, -1)
  );
  const days = yield* routines.dayStatesOf({
    routineId: routine.routineId,
    from: addDays(today, 1 - shownDays),
    to: today,
    today,
    timeZone: timeZone.value,
  });
  return {
    today,
    streak: Math.max(ofToday.streak, ofYesterday.streak),
    doneThisWeek: ofToday.doneThisWeek,
    daysThisWeek: ofToday.daysThisWeek,
    days: Option.getOrElse(days, () => []).map(({ period, state }) => ({
      period,
      state,
    })),
  };
});
