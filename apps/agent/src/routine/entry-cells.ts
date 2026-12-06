import { Option, Schema } from "effect";

import type { NumberOfField } from "./derived-expression.ts";
import { fieldUnitOf } from "./tracker-fields.ts";
import type {
  EntryValues,
  StoredValue,
  TrackerField,
} from "./tracker-fields.ts";
import { convertedAmount } from "./units.ts";

export type Cell = number | string | boolean;

const isFiniteNumber = Schema.is(Schema.Finite);

export const numericFieldTypes: ReadonlySet<TrackerField["type"]> = new Set([
  "number",
  "duration",
  "count",
  "scale",
]);

export const isNumericField = (field: TrackerField) =>
  numericFieldTypes.has(field.type);

export const cellOf = (
  field: TrackerField,
  value: StoredValue
): Option.Option<Cell> => {
  if (typeof value !== "object") {
    return Option.some(value);
  }
  const unit = fieldUnitOf(field);
  return unit === undefined
    ? Option.some(value.amount)
    : convertedAmount(value.amount, value.unit, unit);
};

export const cellOfEntry = (
  fields: readonly TrackerField[],
  values: EntryValues,
  key: string
): Option.Option<Cell> => {
  const field = fields.find((candidate) => candidate.key === key);
  const value = values[key];
  return field === undefined || value === undefined
    ? Option.none()
    : cellOf(field, value);
};

export const numberOfEntry =
  (fields: readonly TrackerField[], values: EntryValues): NumberOfField =>
  (key) =>
    Option.filter(cellOfEntry(fields, values, key), isFiniteNumber);
