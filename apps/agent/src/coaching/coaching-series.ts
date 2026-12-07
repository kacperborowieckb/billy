import { Option } from "effect";

import { numberOfEntry } from "../routine/entry-cells.ts";
import type { WeeklyTarget } from "../routine/routine-manifest.ts";
import { addDays, weekStartOf } from "../routine/routine-period.ts";
import type { EntryOrigin } from "../routine/routine-values.ts";
import { doneFieldKey, fieldUnitOf } from "../routine/tracker-fields.ts";
import type { EntryValues, TrackerField } from "../routine/tracker-fields.ts";
import { roundedAmount } from "../routine/units.ts";
import { volumeKey, workoutDerivedFieldsOf } from "../routine/workout-set.ts";
import type { CoachingLevel } from "./coaching-level.ts";

export interface SeriesEntry {
  readonly entryId?: string;
  readonly period: string;
  readonly values: EntryValues;
  readonly origin: EntryOrigin;
  readonly loggedAtLocalTime: string;
}

export interface RoutineSeries {
  readonly routineId: string;
  readonly version: number;
  readonly name: string;
  readonly checkInTime: string;
  readonly target: WeeklyTarget | undefined;
  readonly coachingLevel: CoachingLevel | undefined;
  readonly fields: readonly TrackerField[];
  readonly entries: readonly SeriesEntry[];
}

export type Measure =
  | { readonly _tag: "DoneDays" }
  | {
      readonly _tag: "Sum";
      readonly key: string;
      readonly unit: string | undefined;
    };

export const doneDays: Measure = { _tag: "DoneDays" };

export const daysInWeek = 7;

export const isDone = (entry: SeriesEntry) =>
  entry.values[doneFieldKey] === true;

export const donePeriodsOf = (series: RoutineSeries) =>
  new Set(series.entries.filter(isDone).map(({ period }) => period));

export const numberOf = (
  series: RoutineSeries,
  entry: SeriesEntry,
  key: string
): Option.Option<number> => {
  const ofField = numberOfEntry(series.fields, entry.values);
  const derived = workoutDerivedFieldsOf(series.fields).find(
    (field) => field.key === key
  );
  return derived === undefined ? ofField(key) : derived.valueOf(ofField);
};

const unitOfKey = (series: RoutineSeries, key: string) => {
  const field = series.fields.find((candidate) => candidate.key === key);
  if (field !== undefined) {
    return fieldUnitOf(field);
  }
  return workoutDerivedFieldsOf(series.fields).find(
    (derived) => derived.key === key
  )?.unit;
};

export const sumOf = (series: RoutineSeries, key: string): Measure => ({
  _tag: "Sum",
  key,
  unit: unitOfKey(series, key),
});

export const targetMeasureOf = (target: WeeklyTarget, series: RoutineSeries) =>
  target.field === undefined ? doneDays : sumOf(series, target.field);

const summedFieldTypes: ReadonlySet<TrackerField["type"]> = new Set([
  "number",
  "duration",
  "count",
]);

export const mainMeasureOf = (series: RoutineSeries): Measure => {
  if (series.target !== undefined) {
    return targetMeasureOf(series.target, series);
  }
  if (workoutDerivedFieldsOf(series.fields).length > 0) {
    return sumOf(series, volumeKey);
  }
  const field = series.fields.find(({ type }) => summedFieldTypes.has(type));
  return field === undefined ? doneDays : sumOf(series, field.key);
};

export interface PeriodRange {
  readonly from: string;
  readonly to: string;
}

const entriesBetween = (series: RoutineSeries, { from, to }: PeriodRange) =>
  series.entries.filter(({ period }) => period >= from && period <= to);

export const measureBetween = (
  series: RoutineSeries,
  measure: Measure,
  range: PeriodRange
) => {
  const entries = entriesBetween(series, range);
  if (measure._tag === "DoneDays") {
    return new Set(entries.filter(isDone).map(({ period }) => period)).size;
  }
  return roundedAmount(
    entries.reduce(
      (total, entry) =>
        total + Option.getOrElse(numberOf(series, entry, measure.key), () => 0),
      0
    )
  );
};

export const weekValueOf = (
  series: RoutineSeries,
  measure: Measure,
  weekStart: string
) =>
  measureBetween(series, measure, {
    from: weekStart,
    to: addDays(weekStart, 6),
  });

export const fullWeekStartsBefore = (today: string, count: number) => {
  const current = weekStartOf(today);
  return Array.from({ length: count }, (_, index) =>
    addDays(current, -daysInWeek * (count - index))
  );
};

export const firstPeriodOf = (series: RoutineSeries) =>
  series.entries[0]?.period;

export const measureUnitText = (measure: Measure) =>
  measure._tag === "DoneDays" ? "days" : (measure.unit ?? "");

export const measureName = (measure: Measure) =>
  measure._tag === "DoneDays" ? "done days" : measure.key;
