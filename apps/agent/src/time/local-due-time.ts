import { DateTime, Option, Schema } from "effect";

export const localDueTimePattern =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})T(?<hour>\d{2}):(?<minute>\d{2})$/u;

export const localDueTimeFormat = "YYYY-MM-DDTHH:mm";

export const LocalDueTimeSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(localDueTimePattern)),
  Schema.annotate({ title: localDueTimeFormat })
);

interface LocalParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

const LocalPartsSchema = Schema.TemplateLiteralParser([
  Schema.NumberFromString,
  "-",
  Schema.NumberFromString,
  "-",
  Schema.NumberFromString,
  "T",
  Schema.NumberFromString,
  ":",
  Schema.NumberFromString,
]);

const decodeLocalParts = Schema.decodeUnknownOption(LocalPartsSchema);

const partsOf = (local: string): Option.Option<LocalParts> =>
  Option.liftPredicate(local, Schema.is(LocalDueTimeSchema)).pipe(
    Option.flatMap(decodeLocalParts),
    Option.map(([year, , month, , day, , hour, , minute]) => ({
      year,
      month,
      day,
      hour,
      minute,
    }))
  );

const isRealCalendarTime = (parts: LocalParts) => {
  const check = DateTime.toParts(DateTime.makeUnsafe(parts));
  return (
    check.year === parts.year &&
    check.month === parts.month &&
    check.day === parts.day &&
    check.hour === parts.hour &&
    check.minute === parts.minute
  );
};

export const realLocalDueTimeOf = (local: string) =>
  partsOf(local).pipe(
    Option.filter(isRealCalendarTime),
    Option.map((parts) => DateTime.makeUnsafe(parts))
  );

export const instantOfLocalDueTime = (
  local: string,
  timeZone: DateTime.TimeZone
): Option.Option<DateTime.Utc> =>
  partsOf(local).pipe(
    Option.filter(isRealCalendarTime),
    Option.flatMap((parts) =>
      DateTime.makeZoned(parts, {
        timeZone,
        adjustForTimeZone: true,
        disambiguation: "later",
      })
    ),
    Option.map(DateTime.toUtc)
  );

export const sameLocalTimeIn = (
  instant: DateTime.Utc,
  from: DateTime.TimeZone,
  to: DateTime.TimeZone
): DateTime.Utc =>
  DateTime.toUtc(
    DateTime.makeZonedUnsafe(
      DateTime.toParts(DateTime.setZone(instant, from)),
      {
        timeZone: to,
        adjustForTimeZone: true,
        disambiguation: "later",
      }
    )
  );
