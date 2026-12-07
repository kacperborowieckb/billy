import { DateTime, Effect } from "effect";

import type { Schedules } from "../schedule/schedules.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";

export const coachingScanTime = "19:00";

interface CoachScheduleRequest {
  readonly timeZone: DateTime.TimeZone.Named;
  readonly sourceEventId: string;
}

export const ensureCoachSchedule = Effect.fnUntraced(
  function* ensureCoachSchedule(
    schedules: Schedules["Service"],
    { timeZone, sourceEventId }: CoachScheduleRequest
  ) {
    const active = yield* schedules.listActive;
    if (active.some(({ action }) => action._tag === "Coach")) {
      return;
    }
    const rule = { _tag: "Daily" as const, time: coachingScanTime };
    yield* schedules.set({
      action: { _tag: "Coach" },
      setBy: "owner",
      dueAt: nextOccurrence(rule, yield* DateTime.now, timeZone),
      repeat: { rule, timeZone },
      sourceEventId,
    });
  }
);
