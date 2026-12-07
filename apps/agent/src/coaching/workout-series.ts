import { Option } from "effect";

import { workoutDerivedFieldsOf } from "../routine/workout-set.ts";
import { numberOf } from "./coaching-series.ts";
import type { RoutineSeries, SeriesEntry } from "./coaching-series.ts";

export const isWorkoutSeries = (series: RoutineSeries) =>
  workoutDerivedFieldsOf(series.fields).length > 0 &&
  series.fields.some(({ key, type }) => key === "exercise" && type === "text");

export const exerciseOf = (entry: SeriesEntry) => {
  const { exercise } = entry.values;
  return typeof exercise === "string" && exercise.trim() !== ""
    ? exercise.trim().toLowerCase()
    : undefined;
};

export interface Session {
  readonly period: string;
  readonly sets: readonly { readonly weight: number; readonly reps: number }[];
}

export const sessionsOf = (
  series: RoutineSeries,
  exercise: string
): readonly Session[] => {
  const byPeriod = new Map<string, Session["sets"][number][]>();
  for (const entry of series.entries) {
    if (exerciseOf(entry) !== exercise) {
      continue;
    }
    const weight = numberOf(series, entry, "weight");
    const reps = numberOf(series, entry, "reps");
    if (Option.isSome(weight) && Option.isSome(reps)) {
      const sets = byPeriod.get(entry.period) ?? [];
      sets.push({ weight: weight.value, reps: reps.value });
      byPeriod.set(entry.period, sets);
    }
  }
  return [...byPeriod.entries()]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([period, sets]) => ({ period, sets }));
};

export const exercisesOf = (series: RoutineSeries) => [
  ...new Set(
    series.entries.flatMap((entry) =>
      Option.toArray(Option.fromNullishOr(exerciseOf(entry)))
    )
  ),
];
