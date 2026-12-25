import { Result } from "effect";

import {
  aggregateOfMetric,
  daysOf,
  inPickedEntry,
} from "./metric-aggregates.ts";
import type { AggregateOf, PickedEntry, Scope } from "./metric-aggregates.ts";
import { invalid, overLimit, unsupported } from "./metric-answer.ts";
import type {
  AggregateValue,
  Checked,
  MetricAnswer,
  MetricOutcome,
} from "./metric-answer.ts";
import { columnsOf, filterTestOf } from "./metric-columns.ts";
import type { Column, Columns, MetricRow } from "./metric-columns.ts";
import { groupedValues } from "./metric-groups.ts";
import type { RoutineDays } from "./metric-groups.ts";
import {
  maxDerivedFields,
  maxFilters,
  maxRowsRead,
  overRowLimitReason,
} from "./metric.ts";
import type { Metric } from "./metric.ts";
import type { TrackerField } from "./tracker-fields.ts";
import { roundedAmount } from "./units.ts";

export interface MetricInput {
  readonly metric: Metric;
  readonly fields: readonly TrackerField[];
  readonly rows: readonly MetricRow[];
  readonly today: string;
  readonly routineDays?: RoutineDays | undefined;
  readonly ofEntry?: PickedEntry | undefined;
}

const supportCheck = (metric: Metric): Checked<void> => {
  if (metric.groupBy !== undefined && metric.compareTo !== undefined) {
    return unsupported(
      "compare_with_group",
      "a query compares two periods or groups, not both"
    );
  }
  if (metric.groupBy !== undefined && metric.aggregate === "streak") {
    return unsupported("streak_by_group", "a streak has no groups");
  }
  if (
    metric.groupBy !== undefined &&
    "field" in metric.groupBy &&
    metric.aggregate === "done_rate"
  ) {
    return unsupported(
      "done_rate_by_field",
      "a done rate groups only by period or by the days of a Routine"
    );
  }
  return Result.succeed(undefined);
};

const rowsMatching = (
  columns: Columns,
  metric: Metric,
  rows: readonly MetricRow[]
): Checked<readonly MetricRow[]> =>
  Result.map(
    Result.all(
      (metric.where ?? []).map((filter) => filterTestOf(columns, filter))
    ),
    (tests) => rows.filter((row) => tests.every((test) => test(row)))
  );

interface Range {
  readonly from: string | undefined;
  readonly to: string;
}

const scopeOf = (
  metric: Metric,
  rows: readonly MetricRow[],
  { from, to }: Range
): Checked<Scope> => {
  if (from !== undefined && from > to) {
    return invalid(`from ${from} is after to ${to}`);
  }
  const inside = rows.filter(
    (row) => row.period <= to && (from === undefined || row.period >= from)
  );
  const daysFrom = from ?? inside[0]?.period;
  const days =
    metric.aggregate === "done_rate" && daysFrom !== undefined
      ? daysOf(daysFrom, to)
      : Result.succeed<readonly string[]>([]);
  return Result.map(days, (found) => ({
    rows: inside,
    days: found,
    endingAt: to,
    from,
  }));
};

const differenceOf = (first: AggregateValue, second: AggregateValue) =>
  typeof first.value === "number" && typeof second.value === "number"
    ? roundedAmount(first.value - second.value)
    : null;

const sizeCheck = ({ rows, metric }: MetricInput): Checked<void> => {
  if (rows.length > maxRowsRead) {
    return overLimit(overRowLimitReason);
  }
  if ((metric.where ?? []).length > maxFilters) {
    return overLimit(`the query has more than ${maxFilters} filters`);
  }
  if ((metric.derived ?? []).length > maxDerivedFields) {
    return overLimit(
      `the query has more than ${maxDerivedFields} derived fields`
    );
  }
  return Result.succeed(undefined);
};

interface Prepared {
  readonly columns: Columns;
  readonly aggregateOf: AggregateOf;
  readonly rows: readonly MetricRow[];
  readonly fieldColumn: Column | undefined;
}

const prepared = (input: MetricInput): Checked<Prepared> =>
  Result.gen(function* prepare() {
    const { metric } = input;
    yield* supportCheck(metric);
    yield* sizeCheck(input);
    const columns = yield* columnsOf(input.fields, metric.derived ?? []);
    const aggregateOf = yield* aggregateOfMetric(
      columns,
      metric.aggregate,
      metric.field
    );
    const rows = yield* rowsMatching(columns, metric, input.rows);
    return {
      columns,
      aggregateOf:
        input.ofEntry === undefined
          ? aggregateOf
          : yield* inPickedEntry(columns, input.ofEntry, aggregateOf),
      rows,
      fieldColumn:
        metric.field === undefined ? undefined : columns.get(metric.field),
    };
  });

const unitlessAggregates: ReadonlySet<Metric["aggregate"]> = new Set([
  "count",
  "distinct_count",
  "streak",
  "done_rate",
]);

const unitOf = (metric: Metric, column: Column | undefined) =>
  column?.numeric === true && !unitlessAggregates.has(metric.aggregate)
    ? column.unit
    : undefined;

const answerOf = (input: MetricInput): Checked<MetricAnswer> =>
  Result.gen(function* answer() {
    const { metric } = input;
    const { columns, aggregateOf, rows, fieldColumn } = yield* prepared(input);
    const to = metric.to ?? input.today;
    const scope = yield* scopeOf(metric, rows, { from: metric.from, to });
    const unit = unitOf(metric, fieldColumn);
    const head = {
      aggregate: metric.aggregate,
      ...(metric.field === undefined ? {} : { field: metric.field }),
      ...(unit === undefined ? {} : { unit }),
      includesDrafts: metric.drafts === true,
      from: metric.from ?? null,
      to,
    };
    if (metric.groupBy !== undefined) {
      const groups = yield* groupedValues(
        { columns, groupBy: metric.groupBy, routineDays: input.routineDays },
        aggregateOf,
        scope
      );
      return { ...head, result: { groups } };
    }
    if (metric.compareTo === undefined) {
      return { ...head, result: aggregateOf(scope) };
    }
    const secondScope = yield* scopeOf(metric, rows, metric.compareTo);
    const first = aggregateOf(scope);
    const second = aggregateOf(secondScope);
    return {
      ...head,
      result: {
        first: { from: metric.from ?? null, to, ...first },
        second: { ...metric.compareTo, ...second },
        difference: differenceOf(first, second),
      },
    };
  });

export const runMetric = (input: MetricInput): MetricOutcome =>
  Result.match(answerOf(input), {
    onFailure: (refused): MetricOutcome => refused,
    onSuccess: (answer): MetricOutcome => ({ _tag: "Answered", answer }),
  });
