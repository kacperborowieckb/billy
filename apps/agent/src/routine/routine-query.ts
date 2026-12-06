import { addDays, weekStartOf } from "./routine-period.ts";

export type MetricQuery =
  | {
      readonly _tag: "Streak";
      readonly trackerId: string;
      readonly endingAt: string;
    }
  | {
      readonly _tag: "DoneCount";
      readonly trackerId: string;
      readonly from: string;
      readonly to: string;
    };

export const streakOf = (
  donePeriods: ReadonlySet<string>,
  endingAt: string
) => {
  let streak = 0;
  let period = endingAt;
  while (donePeriods.has(period)) {
    streak += 1;
    period = addDays(period, -1);
  }
  return streak;
};

export const doneCountOf = (
  donePeriods: ReadonlySet<string>,
  from: string,
  to: string
) => [...donePeriods].filter((period) => period >= from && period <= to).length;

export const metricOf = (
  query: MetricQuery,
  donePeriods: ReadonlySet<string>
) =>
  query._tag === "Streak"
    ? streakOf(donePeriods, query.endingAt)
    : doneCountOf(donePeriods, query.from, query.to);

export const periodsSoFarInWeek = (period: string) => {
  let days = 1;
  for (let day = weekStartOf(period); day < period; day = addDays(day, 1)) {
    days += 1;
  }
  return days;
};

export const weekQueryOf = (
  trackerId: string,
  period: string
): MetricQuery => ({
  _tag: "DoneCount",
  trackerId,
  from: weekStartOf(period),
  to: period,
});
