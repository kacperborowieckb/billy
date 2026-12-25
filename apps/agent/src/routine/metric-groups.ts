import { Option, Result } from "effect";

import type { AggregateOf, Scope } from "./metric-aggregates.ts";
import { invalid, overLimit } from "./metric-answer.ts";
import type { Checked, GroupValue } from "./metric-answer.ts";
import { columnNamed, textKeyOf } from "./metric-columns.ts";
import type { Columns, MetricRow } from "./metric-columns.ts";
import { maxGroups } from "./metric.ts";
import type { MetricGroupBy, PeriodGroup } from "./metric.ts";
import { weekdayIndexOf, weekStartOf } from "./routine-period.ts";

export interface RoutineDays {
  readonly name: string;
  readonly days: ReadonlySet<string>;
}

interface Grouping {
  readonly ofRow: (row: MetricRow) => Option.Option<string>;
  readonly ofDay: ((day: string) => string) | undefined;
  readonly compare: (first: string, second: string) => number;
}

const weekdayLabels = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

const sundayIndex = 0;

const saturdayIndex = 6;

const byText = (first: string, second: string) => first.localeCompare(second);

const byNumber = (first: string, second: string) =>
  Number(first) - Number(second);

const mondayFirstRank = (group: string) => {
  const labels: readonly string[] = weekdayLabels;
  return (labels.indexOf(group) + 6) % 7;
};

const byWeekday = (first: string, second: string) =>
  mondayFirstRank(first) - mondayFirstRank(second);

export const periodGroupOf = (group: PeriodGroup, period: string): string => {
  switch (group) {
    case "day": {
      return period;
    }
    case "week": {
      return `week of ${weekStartOf(period)}`;
    }
    case "month": {
      return period.slice(0, 7);
    }
    case "weekday": {
      return weekdayLabels[weekdayIndexOf(period)] ?? "";
    }
    case "weekpart": {
      const index = weekdayIndexOf(period);
      return index === sundayIndex || index === saturdayIndex
        ? "weekend"
        : "weekday";
    }
    default: {
      return group satisfies never;
    }
  }
};

const byDay = (
  ofDay: (day: string) => string,
  compare: Grouping["compare"] = byText
): Grouping => ({
  ofRow: (row) => Option.some(ofDay(row.period)),
  ofDay,
  compare,
});

const groupingOf = (
  columns: Columns,
  groupBy: MetricGroupBy,
  routineDays: RoutineDays | undefined
): Checked<Grouping> => {
  if ("period" in groupBy) {
    return Result.succeed(
      byDay(
        (day) => periodGroupOf(groupBy.period, day),
        groupBy.period === "weekday" ? byWeekday : byText
      )
    );
  }
  if ("routineDays" in groupBy) {
    return routineDays === undefined
      ? invalid(`${groupBy.routineDays} is not a Routine id`)
      : Result.succeed(
          byDay((day) =>
            routineDays.days.has(day)
              ? `on ${routineDays.name} days`
              : "on other days"
          )
        );
  }
  return Result.map(columnNamed(columns, groupBy.field), (column) => ({
    ofRow: (row: MetricRow) => Option.map(column.cellOf(row), textKeyOf),
    ofDay: undefined,
    compare: column.numeric ? byNumber : byText,
  }));
};

const isNumberText = (text: string) =>
  text !== "" && Number.isFinite(Number(text));

export const inGroupOrder = (
  groupBy: MetricGroupBy,
  groups: readonly string[]
) => {
  if ("period" in groupBy && groupBy.period === "weekday") {
    return groups.toSorted(byWeekday);
  }
  return groups.toSorted(
    "field" in groupBy && groups.every(isNumberText) ? byNumber : byText
  );
};

const collected = <Item>(
  items: readonly Item[],
  groupOf: (item: Item) => Option.Option<string>
) => {
  const byGroup = new Map<string, Item[]>();
  for (const item of items) {
    const group = groupOf(item);
    if (Option.isSome(group)) {
      byGroup.set(group.value, [...(byGroup.get(group.value) ?? []), item]);
    }
  }
  return byGroup;
};

export interface GroupRequest {
  readonly columns: Columns;
  readonly groupBy: MetricGroupBy;
  readonly routineDays: RoutineDays | undefined;
}

export const groupedValues = (
  { columns, groupBy, routineDays }: GroupRequest,
  aggregateOf: AggregateOf,
  scope: Scope
): Checked<readonly GroupValue[]> =>
  Result.gen(function* grouped() {
    const grouping = yield* groupingOf(columns, groupBy, routineDays);
    const rowsByGroup = collected(scope.rows, grouping.ofRow);
    const { ofDay } = grouping;
    const daysByGroup =
      ofDay === undefined
        ? new Map<string, string[]>()
        : collected(scope.days, (day) => Option.some(ofDay(day)));
    const groups = [...new Set([...rowsByGroup.keys(), ...daysByGroup.keys()])];
    if (groups.length > maxGroups) {
      return yield* overLimit(
        `the query makes ${groups.length} groups, more than ${maxGroups}; group by a longer period or give a shorter from..to`
      );
    }
    return groups.toSorted(grouping.compare).map((group) => ({
      group,
      ...aggregateOf({
        ...scope,
        rows: rowsByGroup.get(group) ?? [],
        days: daysByGroup.get(group) ?? [],
      }),
    }));
  });
