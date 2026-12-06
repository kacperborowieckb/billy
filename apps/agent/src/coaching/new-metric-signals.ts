import { Option } from "effect";

import { fieldUnitOf } from "../routine/tracker-fields.ts";
import { canConvert } from "../routine/units.ts";
import { numberOf } from "./coaching-series.ts";
import type { RoutineSeries } from "./coaching-series.ts";
import type { CoachingSignal } from "./coaching-signal.ts";
import { isWorkoutSeries } from "./workout-series.ts";

export const minEntriesForNewMetric = 5;

interface DerivedMetric {
  readonly metric: string;
  readonly keys: readonly [string, string];
}

const derivedMetricsOf = (series: RoutineSeries): readonly DerivedMetric[] => {
  const distance = series.fields.find(
    (field) =>
      field.type === "number" &&
      Option.isSome(Option.fromNullishOr(fieldUnitOf(field))) &&
      canConvert(fieldUnitOf(field) ?? "", "m")
  );
  const duration = series.fields.find(({ type }) => type === "duration");
  return [
    ...(isWorkoutSeries(series)
      ? [
          {
            metric: "volume and estimated 1RM",
            keys: ["weight", "reps"] as const,
          },
        ]
      : []),
    ...(distance !== undefined && duration !== undefined
      ? [{ metric: "pace", keys: [distance.key, duration.key] as const }]
      : []),
  ];
};

export const newMetricSignalsOf = (
  series: RoutineSeries
): readonly CoachingSignal[] =>
  derivedMetricsOf(series).flatMap(({ metric, keys }) => {
    const entries = series.entries.filter((entry) =>
      keys.every((key) => Option.isSome(numberOf(series, entry, key)))
    ).length;
    return entries < minEntriesForNewMetric
      ? []
      : [
          {
            kind: "new_metric",
            key: `new_metric:${series.routineId}:${metric}`,
            routineId: series.routineId,
            numbers: { metric, fromFields: keys.join(", "), entries },
          } satisfies CoachingSignal,
        ];
  });
