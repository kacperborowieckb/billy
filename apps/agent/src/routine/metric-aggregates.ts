import { Option, Result } from "effect";

import type { Cell } from "./entry-cells.ts";
import { invalid, overLimit } from "./metric-answer.ts";
import type { AggregateValue, Checked } from "./metric-answer.ts";
import { columnNamed, textKeyOf } from "./metric-columns.ts";
import type { Column, Columns, MetricRow } from "./metric-columns.ts";
import { maxRowsRead } from "./metric.ts";
import type { Aggregate } from "./metric.ts";
import { addDays, daysFromTo } from "./routine-period.ts";
import { doneFieldKey } from "./tracker-fields.ts";
import { roundedAmount } from "./units.ts";

export interface Scope {
  readonly rows: readonly MetricRow[];
  readonly days: readonly string[];
  readonly endingAt: string;
  readonly from: string | undefined;
}

export type AggregateOf = (scope: Scope) => AggregateValue;

const numericAggregates: ReadonlySet<Aggregate> = new Set([
  "sum",
  "average",
  "min",
  "max",
  "best",
]);

const fieldColumnOf = (
  columns: Columns,
  aggregate: Aggregate,
  key: string | undefined
): Checked<Column | undefined> => {
  if (key === undefined) {
    return aggregate === "count"
      ? Result.succeed(undefined)
      : invalid(`${aggregate} needs a field`);
  }
  return Result.flatMap(columnNamed(columns, key), (column) =>
    numericAggregates.has(aggregate) && !column.numeric
      ? invalid(`${aggregate} needs a number field; ${key} is not one`)
      : Result.succeed(column)
  );
};

const byTime = (first: MetricRow, second: MetricRow) =>
  first.period === second.period
    ? first.createdAt.localeCompare(second.createdAt)
    : first.period.localeCompare(second.period);

interface Measured {
  readonly value: number;
  readonly period: string;
}

const measuredOf = (rows: readonly MetricRow[], column: Column) =>
  rows.toSorted(byTime).flatMap((row): Measured[] =>
    Option.match(column.cellOf(row), {
      onNone: () => [],
      onSome: (cell) =>
        typeof cell === "number" ? [{ value: cell, period: row.period }] : [],
    })
  );

const shownCell = (cell: Cell) =>
  typeof cell === "number" ? roundedAmount(cell) : cell;

const totalOf = (values: readonly number[]) => {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total;
};

const numericValueOf = (
  aggregate: "sum" | "average" | "min" | "max",
  values: readonly number[]
): number | null => {
  if (aggregate === "sum") {
    return roundedAmount(totalOf(values));
  }
  if (values.length === 0) {
    return null;
  }
  switch (aggregate) {
    case "average": {
      return roundedAmount(totalOf(values) / values.length);
    }
    case "min": {
      return roundedAmount(Math.min(...values));
    }
    case "max": {
      return roundedAmount(Math.max(...values));
    }
    default: {
      return aggregate satisfies never;
    }
  }
};

export const currentStreakOf = (
  donePeriods: ReadonlySet<string>,
  endingAt: string,
  from: string | undefined
) => {
  const counts = (period: string) =>
    donePeriods.has(period) && (from === undefined || period >= from);
  let period = donePeriods.has(endingAt) ? endingAt : addDays(endingAt, -1);
  let streak = 0;
  while (counts(period)) {
    streak += 1;
    period = addDays(period, -1);
  }
  return streak;
};

export const daysOf = (
  from: string,
  to: string
): Checked<readonly string[]> => {
  const count = daysFromTo(from, to);
  if (count > maxRowsRead) {
    return overLimit(
      `the range has ${count} days, more than ${maxRowsRead}; give a shorter from..to`
    );
  }
  return Result.succeed(
    Array.from({ length: Math.max(count, 0) }, (_, index) =>
      addDays(from, index)
    )
  );
};

const bestOf = (measured: readonly Measured[]) => {
  let best: Measured | undefined;
  for (const candidate of measured) {
    if (best === undefined || candidate.value > best.value) {
      best = candidate;
    }
  }
  return best;
};

const valueAndPeriod = (
  found: { readonly value: Cell; readonly period: string } | undefined,
  rows: number
): AggregateValue =>
  found === undefined
    ? { value: null, rows }
    : { value: shownCell(found.value), period: found.period, rows };

const lastOf = (rows: readonly MetricRow[], column: Column) =>
  rows
    .toSorted(byTime)
    .flatMap((row) =>
      Option.match(column.cellOf(row), {
        onNone: () => [],
        onSome: (value) => [{ value, period: row.period }],
      })
    )
    .at(-1);

const entryPickers = ["max", "min", "best", "last"] as const;

type EntryPicker = (typeof entryPickers)[number];

export interface PickedEntry {
  readonly aggregate: EntryPicker;
  readonly field: string;
}

export const picksOneEntry = (aggregate: Aggregate): aggregate is EntryPicker =>
  entryPickers.some((picker) => picker === aggregate);

const isPickedOver = (
  aggregate: EntryPicker,
  candidate: Cell,
  picked: Cell
) => {
  if (aggregate === "last") {
    return true;
  }
  return aggregate === "min" ? candidate < picked : candidate > picked;
};

const pickedRowOf = (
  rows: readonly MetricRow[],
  aggregate: EntryPicker,
  column: Column
) => {
  let picked: { readonly row: MetricRow; readonly cell: Cell } | undefined;
  for (const row of rows.toSorted(byTime)) {
    const cell = Option.getOrUndefined(column.cellOf(row));
    if (
      cell !== undefined &&
      (picked === undefined || isPickedOver(aggregate, cell, picked.cell))
    ) {
      picked = { row, cell };
    }
  }
  return picked?.row;
};

export const inPickedEntry = (
  columns: Columns,
  { aggregate, field }: PickedEntry,
  aggregateOf: AggregateOf
): Checked<AggregateOf> =>
  Result.map(columnNamed(columns, field), (column) => (scope) => {
    const row = pickedRowOf(scope.rows, aggregate, column);
    return aggregateOf({ ...scope, rows: row === undefined ? [] : [row] });
  });

const distinctCountOf = (rows: readonly MetricRow[], column: Column) =>
  new Set(
    rows.flatMap((row) =>
      Option.match(column.cellOf(row), {
        onNone: () => [],
        onSome: (cell) => [textKeyOf(cell)],
      })
    )
  ).size;

const donePeriodsOf = (rows: readonly MetricRow[], done: Column) =>
  new Set(
    rows.flatMap((row) =>
      Option.exists(done.cellOf(row), (cell) => cell === true)
        ? [row.period]
        : []
    )
  );

const doneRateOf = (scope: Scope, done: Column): AggregateValue => {
  const donePeriods = donePeriodsOf(scope.rows, done);
  const doneDays = scope.days.filter((day) => donePeriods.has(day)).length;
  const days = scope.days.length;
  return {
    value: days === 0 ? null : roundedAmount(doneDays / days),
    doneDays,
    days,
    rows: scope.rows.length,
  };
};

const fieldAggregateOf =
  (aggregate: Aggregate, column: Column | undefined): AggregateOf =>
  ({ rows }) => {
    if (column === undefined) {
      return { value: rows.length, rows: rows.length };
    }
    switch (aggregate) {
      case "sum":
      case "average":
      case "min":
      case "max": {
        return {
          value: numericValueOf(
            aggregate,
            measuredOf(rows, column).map(({ value }) => value)
          ),
          rows: rows.length,
        };
      }
      case "best": {
        return valueAndPeriod(bestOf(measuredOf(rows, column)), rows.length);
      }
      case "last": {
        return valueAndPeriod(lastOf(rows, column), rows.length);
      }
      case "distinct_count": {
        return { value: distinctCountOf(rows, column), rows: rows.length };
      }
      case "count": {
        return {
          value: rows.filter((row) => Option.isSome(column.cellOf(row))).length,
          rows: rows.length,
        };
      }
      case "streak":
      case "done_rate": {
        return { value: null, rows: rows.length };
      }
      default: {
        return aggregate satisfies never;
      }
    }
  };

export const aggregateOfMetric = (
  columns: Columns,
  aggregate: Aggregate,
  key: string | undefined
): Checked<AggregateOf> => {
  if (aggregate === "streak" || aggregate === "done_rate") {
    if (key !== undefined) {
      return invalid(`${aggregate} counts done days and takes no field`);
    }
    if (!columns.has(doneFieldKey)) {
      return invalid(
        `${aggregate} needs a Routine that logs ${doneFieldKey}, and this one does not; leave it out, or count the entries`
      );
    }
    return Result.map(columnNamed(columns, doneFieldKey), (done): AggregateOf =>
      aggregate === "streak"
        ? (scope) => ({
            value: currentStreakOf(
              donePeriodsOf(scope.rows, done),
              scope.endingAt,
              scope.from
            ),
            rows: scope.rows.length,
          })
        : (scope) => doneRateOf(scope, done)
    );
  }
  return Result.map(fieldColumnOf(columns, aggregate, key), (column) =>
    fieldAggregateOf(aggregate, column)
  );
};
