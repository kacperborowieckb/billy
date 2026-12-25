import { DateTime, Option, Schema } from "effect";

import {
  addDays,
  addMonths,
  monthStartOf,
  weekStartOf,
} from "../routine/routine-period.ts";
import { instantOfLocalDueTime } from "../time/local-due-time.ts";

export const relativeDateGrammar =
  "{{today}}, {{week}} (the Monday of this week), or {{month}} (its first day), with a shift such as {{week + 1 week}} or {{today - 3 days}} (days, weeks, months), and a form: | date (2026-12-07, the default), | instant (local midnight as an ISO time with its offset), or | epoch (local midnight in seconds)";

const relativeDatePattern =
  /\{\{\s*(?<anchor>today|week|month)(?:\s*(?<sign>[+-])\s*(?<count>\d{1,3})\s+(?<unit>day|week|month)s?)?(?:\s*\|\s*(?<form>date|instant|epoch))?\s*\}\}/gu;

const RelativeDateSchema = Schema.Struct({
  anchor: Schema.Literals(["today", "week", "month"]),
  sign: Schema.optional(Schema.Literals(["+", "-"])),
  count: Schema.optional(Schema.NumberFromString),
  unit: Schema.optional(Schema.Literals(["day", "week", "month"])),
  form: Schema.optional(Schema.Literals(["date", "instant", "epoch"])),
});

export interface DayInZone {
  readonly today: string;
  readonly timeZone: DateTime.TimeZone;
}

type RelativeDate = typeof RelativeDateSchema.Type;

const decodeRelativeDate = Schema.decodeUnknownSync(RelativeDateSchema);

const anchorDayOf = (anchor: RelativeDate["anchor"], today: string) => {
  switch (anchor) {
    case "today": {
      return today;
    }
    case "week": {
      return weekStartOf(today);
    }
    case "month": {
      return monthStartOf(today);
    }
    default: {
      return anchor satisfies never;
    }
  }
};

const shiftedDayOf = (
  day: string,
  { sign, count = 0, unit = "day" }: RelativeDate
) => {
  const shift = sign === "-" ? -count : count;
  switch (unit) {
    case "day": {
      return addDays(day, shift);
    }
    case "week": {
      return addDays(day, shift * 7);
    }
    case "month": {
      return addMonths(day, shift);
    }
    default: {
      return unit satisfies never;
    }
  }
};

const midnightOf = (day: string, timeZone: DateTime.TimeZone) =>
  Option.getOrThrow(instantOfLocalDueTime(`${day}T00:00`, timeZone));

const writtenDayOf = (
  day: string,
  form: RelativeDate["form"],
  timeZone: DateTime.TimeZone
) => {
  switch (form) {
    case "instant": {
      return DateTime.formatIsoOffset(
        DateTime.setZone(midnightOf(day, timeZone), timeZone)
      );
    }
    case "epoch": {
      return String(DateTime.toEpochMillis(midnightOf(day, timeZone)) / 1000);
    }
    case "date":
    case undefined: {
      return day;
    }
    default: {
      return form satisfies never;
    }
  }
};

const textOnDay = (text: string, { today, timeZone }: DayInZone) =>
  text.replaceAll(relativeDatePattern, (...match) => {
    const date = decodeRelativeDate(match.at(-1));
    return writtenDayOf(
      shiftedDayOf(anchorDayOf(date.anchor, today), date),
      date.form,
      timeZone
    );
  });

const mappedTexts = (
  value: Schema.Json,
  textOf: (text: string) => string
): Schema.Json => {
  if (typeof value === "string") {
    return textOf(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => mappedTexts(item, textOf));
  }
  return value !== null && typeof value === "object"
    ? mappedArguments(value as ReadArguments, textOf)
    : value;
};

export type ReadArguments = Readonly<Record<string, Schema.Json>>;

const mappedArguments = (
  args: ReadArguments,
  textOf: (text: string) => string
): ReadArguments =>
  Object.fromEntries(
    Object.entries(args).map(([name, value]) => [
      name,
      mappedTexts(value, textOf),
    ])
  );

export const periodOnDay = (period: string, today: string) =>
  textOnDay(period, { today, timeZone: DateTime.zoneMakeOffset(0) });

export const isKnownRelativeDate = (text: string) =>
  text.replaceAll(relativeDatePattern, "") === "";

export const argumentsOnDay = (args: ReadArguments, days: DayInZone) =>
  mappedArguments(args, (text) => textOnDay(text, days));

export const hasUnknownRelativeDate = (args: ReadArguments) => {
  let unknown = false;
  mappedArguments(args, (text) => {
    unknown ||= text.replaceAll(relativeDatePattern, "").includes("{{");
    return text;
  });
  return unknown;
};
