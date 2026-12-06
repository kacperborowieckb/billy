import { Schema } from "effect";

import { weekdayNames } from "../time/recurrence-rule.ts";
import { daysBetween, PeriodSchema, weekdayOf } from "./routine-period.ts";

export const minEveryDays = 2;

export const maxEveryDays = 30;

const EveryDaysSchema = Schema.Int.check(
  Schema.isBetween({ minimum: minEveryDays, maximum: maxEveryDays })
);

const WeekdayListSchema = Schema.NonEmptyArray(Schema.Literals(weekdayNames));

export const CheckInRhythmSchema = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal("Daily") }),
  Schema.Struct({
    _tag: Schema.Literal("Weekdays"),
    weekdays: WeekdayListSchema,
  }),
  Schema.Struct({
    _tag: Schema.Literal("EveryNDays"),
    days: EveryDaysSchema,
    from: PeriodSchema,
  }),
]);

export type CheckInRhythm = typeof CheckInRhythmSchema.Type;

export const dailyRhythm: CheckInRhythm = { _tag: "Daily" };

export const RhythmInputSchema = Schema.Union([
  Schema.Literals(["daily", "weekdays"]),
  Schema.Struct({ weekdays: WeekdayListSchema }),
  Schema.Struct({ everyDays: EveryDaysSchema }),
]);

export type RhythmInput = typeof RhythmInputSchema.Type;

const workWeek = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
] as const;

export const rhythmOfInput = (
  input: RhythmInput,
  today: string
): CheckInRhythm => {
  if (input === "daily") {
    return dailyRhythm;
  }
  if (input === "weekdays") {
    return { _tag: "Weekdays", weekdays: workWeek };
  }
  return "weekdays" in input
    ? { _tag: "Weekdays", weekdays: input.weekdays }
    : { _tag: "EveryNDays", days: input.everyDays, from: today };
};

export const isDueOn = (rhythm: CheckInRhythm, period: string) => {
  switch (rhythm._tag) {
    case "Daily": {
      return true;
    }
    case "Weekdays": {
      return rhythm.weekdays.includes(weekdayOf(period));
    }
    case "EveryNDays": {
      const days = daysBetween(rhythm.from, period);
      return days >= 0 && days % rhythm.days === 0;
    }
    default: {
      return rhythm satisfies never;
    }
  }
};

const isWorkWeek = (weekdays: readonly string[]) =>
  weekdays.length === workWeek.length &&
  workWeek.every((day) => weekdays.includes(day));

const rhythmWords = (rhythm: CheckInRhythm) => {
  switch (rhythm._tag) {
    case "Daily": {
      return "daily";
    }
    case "Weekdays": {
      return isWorkWeek(rhythm.weekdays)
        ? "weekdays"
        : weekdayNames
            .filter((day) => rhythm.weekdays.includes(day))
            .map((day) => day.slice(0, 3))
            .join(", ");
    }
    case "EveryNDays": {
      return `every ${rhythm.days} days`;
    }
    default: {
      return rhythm satisfies never;
    }
  }
};

export const checkInRhythmText = (rhythm: CheckInRhythm, time: string) =>
  `${rhythmWords(rhythm)} at ${time}`;
