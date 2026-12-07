import { DateTime, Effect } from "effect";

import type { Schedules } from "../schedule/schedules.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";

export interface CheckInMove {
  readonly scheduleId: string;
  readonly time: string;
  readonly timeZone: DateTime.TimeZone.Named;
  readonly eventId: string;
}

export const moveCheckIn = Effect.fnUntraced(function* moveCheckIn(
  schedules: Schedules["Service"],
  { scheduleId, time, timeZone, eventId }: CheckInMove
) {
  const rule = { _tag: "Daily" as const, time };
  yield* schedules.change({
    scheduleId,
    dueAt: nextOccurrence(rule, yield* DateTime.now, timeZone),
    repeat: { rule, timeZone },
    eventId,
  });
});
