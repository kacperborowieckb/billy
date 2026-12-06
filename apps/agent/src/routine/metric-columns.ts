import { Option, Result, Schema } from "effect";

import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";
import {
  evaluate,
  fieldKeysOf,
  parseExpression,
} from "./derived-expression.ts";
import type { Expression } from "./derived-expression.ts";
import { cellOfEntry, isNumericField, numberOfEntry } from "./entry-cells.ts";
import type { Cell } from "./entry-cells.ts";
import { invalid, overLimit } from "./metric-answer.ts";
import type { Checked } from "./metric-answer.ts";
import type { DerivedFieldRequest, MetricFilter } from "./metric.ts";
import { fieldUnitOf } from "./tracker-fields.ts";
import type { EntryValues, TrackerField } from "./tracker-fields.ts";
import { convertedAmount, roundedAmount } from "./units.ts";
import { workoutDerivedFieldsOf } from "./workout-set.ts";

export interface MetricRow {
  readonly period: string;
  readonly createdAt: string;
  readonly values: EntryValues;
}

export interface Column {
  readonly numeric: boolean;
  readonly unit: string | undefined;
  readonly field: TrackerField | undefined;
  readonly cellOf: (row: MetricRow) => Option.Option<Cell>;
}

export type Columns = ReadonlyMap<string, Column>;

export type RowTest = (row: MetricRow) => boolean;

const fieldColumnOf = (
  fields: readonly TrackerField[],
  field: TrackerField
): Column => ({
  numeric: isNumericField(field),
  unit: fieldUnitOf(field),
  field,
  cellOf: (row) => cellOfEntry(fields, row.values, field.key),
});

const trackerColumnsOf = (fields: readonly TrackerField[]) => {
  const columns = new Map<string, Column>(
    fields.map((field) => [field.key, fieldColumnOf(fields, field)])
  );
  for (const derived of workoutDerivedFieldsOf(fields)) {
    if (!columns.has(derived.key)) {
      columns.set(derived.key, {
        numeric: true,
        unit: derived.unit,
        field: undefined,
        cellOf: (row) => derived.valueOf(numberOfEntry(fields, row.values)),
      });
    }
  }
  return columns;
};

const usedFieldCheck = (
  columns: Columns,
  derivedKey: string,
  used: string
): Checked<void> => {
  const column = columns.get(used);
  if (column === undefined) {
    return invalid(`${derivedKey}: ${used} is not a field`);
  }
  if (column.field === undefined) {
    return overLimit(
      `${derivedKey} uses the derived field ${used}; a derived field can use only Tracker fields (1 level of derived fields)`
    );
  }
  return column.numeric
    ? Result.succeed(undefined)
    : invalid(`${derivedKey}: ${used} is not a number field`);
};

const derivedExpressionOf = (
  columns: Columns,
  { key, expression }: DerivedFieldRequest
): Checked<Expression> =>
  Result.gen(function* derivedExpression() {
    if (columns.has(key)) {
      return yield* invalid(
        `${key} is already a field; give the derived field another key`
      );
    }
    const parsed = parseExpression(expression);
    if (Result.isFailure(parsed)) {
      return yield* invalid(`${key}: ${parsed.failure}`);
    }
    for (const used of fieldKeysOf(parsed.success)) {
      yield* usedFieldCheck(columns, key, used);
    }
    return parsed.success;
  });

export const columnsOf = (
  fields: readonly TrackerField[],
  derived: readonly DerivedFieldRequest[]
): Checked<Columns> =>
  Result.gen(function* columnsEffect() {
    const columns = trackerColumnsOf(fields);
    for (const request of derived) {
      const expression = yield* derivedExpressionOf(columns, request);
      columns.set(request.key, {
        numeric: true,
        unit: undefined,
        field: undefined,
        cellOf: (row) =>
          evaluate(expression, numberOfEntry(fields, row.values)),
      });
    }
    return columns;
  });

export const columnNamed = (columns: Columns, key: string): Checked<Column> => {
  const column = columns.get(key);
  return column === undefined
    ? invalid(
        `${key} is not a field; the fields are ${[...columns.keys()].join(", ")}`
      )
    : Result.succeed(column);
};

export const textKeyOf = (cell: Cell) => {
  if (typeof cell === "number") {
    return String(roundedAmount(cell));
  }
  return typeof cell === "string" ? cell.trim().toLowerCase() : String(cell);
};

const isClockTime = Schema.is(LocalClockTimeSchema);

const amountPattern =
  /^\s*(?<amount>-?\d+(?:\.\d+)?)\s*(?<unit>[a-zA-Z]+)\s*$/u;

const filterNumberOf = (
  column: Column,
  { field, value }: MetricFilter
): Checked<number> => {
  if (typeof value === "number") {
    return Result.succeed(value);
  }
  const groups =
    typeof value === "string" ? amountPattern.exec(value)?.groups : undefined;
  const { unit } = column;
  const converted =
    groups === undefined || unit === undefined
      ? Option.none<number>()
      : convertedAmount(Number(groups["amount"]), groups["unit"] ?? "", unit);
  return Option.match(converted, {
    onNone: () =>
      invalid(
        `${field} compares with a number${unit === undefined ? "" : ` in ${unit}`}`
      ),
    onSome: Result.succeed,
  });
};

const compared = <Value extends number | string>(
  left: Value,
  operator: MetricFilter["op"],
  right: Value
) => {
  switch (operator) {
    case "=": {
      return left === right;
    }
    case "!=": {
      return left !== right;
    }
    case ">": {
      return left > right;
    }
    case ">=": {
      return left >= right;
    }
    case "<": {
      return left < right;
    }
    case "<=": {
      return left <= right;
    }
    default: {
      return operator satisfies never;
    }
  }
};

const isEquality = (operator: MetricFilter["op"]) =>
  operator === "=" || operator === "!=";

const textTestOf = (column: Column, filter: MetricFilter): Checked<RowTest> => {
  if (column.field?.type === "done" && typeof filter.value !== "boolean") {
    return invalid(`${filter.field} compares with true or false`);
  }
  const ordered = column.field?.type === "time";
  if (ordered && !isClockTime(filter.value)) {
    return invalid(`${filter.field} compares with a time as HH:mm`);
  }
  if (!(ordered || isEquality(filter.op))) {
    return invalid(`${filter.field} takes only = or !=`);
  }
  const target = textKeyOf(filter.value);
  return Result.succeed((row) =>
    Option.exists(column.cellOf(row), (cell) =>
      compared(textKeyOf(cell), filter.op, target)
    )
  );
};

export const filterTestOf = (
  columns: Columns,
  filter: MetricFilter
): Checked<RowTest> =>
  Result.gen(function* filterTest() {
    const column = yield* columnNamed(columns, filter.field);
    if (!column.numeric) {
      return yield* textTestOf(column, filter);
    }
    const target = yield* filterNumberOf(column, filter);
    return (row: MetricRow) =>
      Option.exists(
        column.cellOf(row),
        (cell) => typeof cell === "number" && compared(cell, filter.op, target)
      );
  });
