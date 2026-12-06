import { Option } from "effect";

import { estimatedOneRepMax } from "./derived-expression.ts";
import type { NumberOfField } from "./derived-expression.ts";
import type { TrackerField } from "./tracker-fields.ts";
import { roundedAmount } from "./units.ts";

export const presets = ["yes_or_no", "workout_set"] as const;

export type Preset = (typeof presets)[number];

export const workoutWeightUnits = ["kg", "lb"] as const;

export type WorkoutWeightUnit = (typeof workoutWeightUnits)[number];

export const workoutSetFieldsOf = (
  unit: WorkoutWeightUnit
): readonly TrackerField[] => [
  { key: "exercise", type: "text" },
  { key: "weight", type: "number", unit },
  { key: "reps", type: "count" },
  { key: "sets", type: "count", optional: true },
];

export const volumeKey = "volume";

export const estimatedOneRepMaxKey = "e1rm";

export const workoutDerivedKeys = [volumeKey, estimatedOneRepMaxKey] as const;

export interface WorkoutDerivedField {
  readonly key: string;
  readonly unit: string | undefined;
  readonly valueOf: (numberOf: NumberOfField) => Option.Option<number>;
}

const isWorkoutSet = (fields: readonly TrackerField[]) =>
  fields.some(({ key, type }) => key === "weight" && type === "number") &&
  fields.some(({ key, type }) => key === "reps" && type === "count");

const volumeOf = (numberOf: NumberOfField) =>
  Option.flatMap(numberOf("weight"), (weight) =>
    Option.map(
      numberOf("reps"),
      (reps) => weight * reps * Option.getOrElse(numberOf("sets"), () => 1)
    )
  );

const estimatedOneRepMaxOf = (numberOf: NumberOfField) =>
  Option.flatMap(numberOf("weight"), (weight) =>
    Option.map(numberOf("reps"), (reps) => estimatedOneRepMax(weight, reps))
  );

export const workoutDerivedFieldsOf = (
  fields: readonly TrackerField[]
): readonly WorkoutDerivedField[] => {
  if (!isWorkoutSet(fields)) {
    return [];
  }
  const unit = fields.find(({ key }) => key === "weight")?.unit;
  return [
    { key: volumeKey, unit, valueOf: volumeOf },
    { key: estimatedOneRepMaxKey, unit, valueOf: estimatedOneRepMaxOf },
  ];
};

export const workoutDerivedValuesOf = (
  fields: readonly TrackerField[],
  numberOf: NumberOfField
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    workoutDerivedFieldsOf(fields).flatMap(({ key, unit, valueOf }) =>
      Option.match(valueOf(numberOf), {
        onNone: () => [],
        onSome: (value) => [
          [
            key,
            `${roundedAmount(value)}${unit === undefined ? "" : ` ${unit}`}`,
          ],
        ],
      })
    )
  );
