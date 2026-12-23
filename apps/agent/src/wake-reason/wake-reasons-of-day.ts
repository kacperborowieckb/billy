import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { startOfLocalDay } from "../time/start-of-local-day.ts";
import type { WakeReasonsOfDay } from "./wake-reasons-of-day-schema.ts";
import { WakeReasons } from "./wake-reasons.ts";
import type { WakePeriod } from "./wake-reasons.ts";

const localDayPeriod = (
  day: string,
  timeZone: DateTime.TimeZone
): WakePeriod => {
  const {
    year,
    month,
    day: dayOfMonth,
  } = DateTime.toPartsUtc(DateTime.makeUnsafe(day));
  const noonOf = (offsetInDays: number) =>
    DateTime.toUtc(
      DateTime.makeZonedUnsafe(
        { year, month, day: dayOfMonth + offsetInDays, hour: 12 },
        { timeZone, adjustForTimeZone: true }
      )
    );
  return {
    from: startOfLocalDay(noonOf(0), timeZone),
    to: startOfLocalDay(noonOf(1), timeZone),
  };
};

export const wakeReasonsOfDay = Effect.fnUntraced(function* wakeReasonsOfDay(
  day: string,
  behavior: Pick<BehaviorConfig, "defaultTimeZone">
) {
  const timeZone = Option.getOrElse(
    yield* ownerTimeZone(behavior),
    (): DateTime.TimeZone => DateTime.zoneMakeNamedUnsafe("UTC")
  );
  const reasons = yield* (yield* WakeReasons).inPeriod(
    localDayPeriod(day, timeZone)
  );
  return {
    day,
    timeZone: DateTime.zoneToString(timeZone),
    reasons,
  } satisfies WakeReasonsOfDay;
});
