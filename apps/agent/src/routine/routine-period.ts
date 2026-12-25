import { DateTime, Schema } from "effect";

import { weekdayNames } from "../time/recurrence-rule.ts";

export const PeriodSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))
);

const monthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const twoDigits = (value: number) => String(value).padStart(2, "0");

const periodOfParts = ({
  year,
  month,
  day,
}: {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}) => `${year}-${twoDigits(month)}-${twoDigits(day)}`;

const dayStartOf = (period: string) =>
  DateTime.makeUnsafe(`${period}T00:00:00Z`);

export const addDays = (period: string, days: number) =>
  periodOfParts(DateTime.toParts(DateTime.add(dayStartOf(period), { days })));

export const addMonths = (period: string, months: number) =>
  periodOfParts(DateTime.toParts(DateTime.add(dayStartOf(period), { months })));

export const localPeriodOf = (
  instant: DateTime.Utc,
  timeZone: DateTime.TimeZone
) => periodOfParts(DateTime.toParts(DateTime.setZone(instant, timeZone)));

export const localClockTimeOf = (
  instant: DateTime.Utc,
  timeZone: DateTime.TimeZone
) => {
  const { hour, minute } = DateTime.toParts(
    DateTime.setZone(instant, timeZone)
  );
  return `${twoDigits(hour)}:${twoDigits(minute)}`;
};

export const checkInPeriodOf = (
  dueAt: DateTime.Utc,
  checkInTime: string,
  timeZone: DateTime.TimeZone
) => {
  const period = localPeriodOf(dueAt, timeZone);
  return localClockTimeOf(dueAt, timeZone) < checkInTime
    ? addDays(period, -1)
    : period;
};

const dayStartHour = 4;

export const loggedPeriodOf = (
  instant: DateTime.Utc,
  timeZone: DateTime.TimeZone
) => {
  const period = localPeriodOf(instant, timeZone);
  const { hour } = DateTime.toParts(DateTime.setZone(instant, timeZone));
  return hour < dayStartHour ? addDays(period, -1) : period;
};

const mondayIndex = 1;

export const weekdayIndexOf = (period: string) =>
  DateTime.toParts(dayStartOf(period)).weekDay;

export const weekStartOf = (period: string) =>
  addDays(period, -((weekdayIndexOf(period) - mondayIndex + 7) % 7));

export const weekEndOf = (period: string) => addDays(weekStartOf(period), 6);

export const monthStartOf = (period: string) => `${period.slice(0, -2)}01`;

const millisInDay = 86_400_000;

export const daysFromTo = (from: string, to: string) =>
  Math.round(
    (DateTime.toEpochMillis(dayStartOf(to)) -
      DateTime.toEpochMillis(dayStartOf(from))) /
      millisInDay
  ) + 1;

export const daysBetween = (from: string, to: string) =>
  daysFromTo(from, to) - 1;

export const weekdayOf = (period: string) =>
  weekdayNames[weekdayIndexOf(period)] ?? "Sunday";

export const periodsFrom = (from: string, to: string) =>
  Array.from({ length: Math.max(0, daysFromTo(from, to)) }, (_, index) =>
    addDays(from, index)
  );

export const periodText = (period: string) => {
  const { weekDay, day, month } = DateTime.toParts(dayStartOf(period));
  return `${weekdayNames[weekDay]?.slice(0, 3)} ${day} ${monthNames[month - 1]}`;
};
