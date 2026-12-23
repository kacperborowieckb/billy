import { DateTime, Option, Schema } from "effect";

const isoTimePattern =
  /^(?<date>\d{4}-\d{2}-\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/u;

const existsInTheCalendar = (date: string) =>
  Option.exists(
    DateTime.make(date),
    (instant) => DateTime.formatIsoDateUtc(instant) === date
  );

const isIsoTime = (text: string) => {
  const date = isoTimePattern.exec(text)?.groups?.date;
  return date !== undefined && existsInTheCalendar(date);
};

const calendarDayPattern = /^\d{4}-\d{2}-\d{2}$/u;

export const CalendarDaySchema = Schema.String.pipe(
  Schema.check(
    Schema.makeFilter(
      (text: string) =>
        calendarDayPattern.test(text) && existsInTheCalendar(text)
    )
  )
);

export const IsoTimeSchema = Schema.String.pipe(
  Schema.check(Schema.makeFilter(isIsoTime)),
  Schema.decodeTo(Schema.DateTimeUtcFromString)
);
