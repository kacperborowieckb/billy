import { DateTime, Effect, Option } from "effect";

import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { namedTimeZone } from "../src/time/time-zone.ts";

const millisPerDay = 24 * 60 * 60 * 1000;

const twoDigits = (value: number) => String(value).padStart(2, "0");

export const ownerZone = Effect.gen(function* ownerZoneEffect() {
  const preferences = yield* OwnerPreferences;
  return (yield* preferences.timeZone).pipe(
    Option.flatMap(namedTimeZone),
    Option.getOrElse(() => DateTime.zoneMakeNamedUnsafe("UTC"))
  );
});

const localDayNumber = (instant: DateTime.Utc, timeZone: DateTime.TimeZone) => {
  const { year, month, day } = DateTime.toParts(
    DateTime.setZone(instant, timeZone)
  );
  return Date.UTC(year, month - 1, day) / millisPerDay;
};

export const localDaysBetween = (
  from: DateTime.Utc,
  to: DateTime.Utc,
  timeZone: DateTime.TimeZone
) => localDayNumber(to, timeZone) - localDayNumber(from, timeZone);

export const localClockTimeOf = (
  instant: DateTime.Utc,
  timeZone: DateTime.TimeZone
) => {
  const { hour, minute } = DateTime.toParts(
    DateTime.setZone(instant, timeZone)
  );
  return `${twoDigits(hour)}:${twoDigits(minute)}`;
};

export const localDueTimeAfterDays = (
  now: DateTime.Utc,
  timeZone: DateTime.TimeZone,
  { days, time }: { readonly days: number; readonly time: string }
) => {
  const { year, month, day } = DateTime.toParts(
    DateTime.add(DateTime.setZone(now, timeZone), { days })
  );
  return `${year}-${twoDigits(month)}-${twoDigits(day)}T${time}`;
};
