import { DateTime, Effect, Option } from "effect";

import { instantOfLocalDueTime } from "./local-due-time.ts";

const zoneOf = (timeZone: string) =>
  Option.getOrElse(DateTime.zoneMakeNamed(timeZone), () =>
    DateTime.zoneMakeOffset(0)
  );

export const localDayNow = (timeZone: string): Effect.Effect<string> =>
  Effect.map(DateTime.now, (now) =>
    DateTime.formatIsoDate(DateTime.setZone(now, zoneOf(timeZone)))
  );

export const lastMinuteOfLocalDay = (day: string, timeZone: string) =>
  instantOfLocalDueTime(`${day}T23:59`, zoneOf(timeZone));
