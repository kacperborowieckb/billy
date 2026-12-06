import type { AggregateValue } from "./metric-answer.ts";
import type { Metric } from "./metric.ts";
import type { TrackerField } from "./tracker-fields.ts";
import { volumeKey, workoutDerivedFieldsOf } from "./workout-set.ts";

export interface PinnedMetric {
  readonly metricId: string;
  readonly name: string;
  readonly unit: string;
  readonly metric: Pick<Metric, "aggregate" | "field">;
  readonly numberOf: (value: AggregateValue | undefined) => number | null;
}

const doneDays: PinnedMetric = {
  metricId: "done-days",
  name: "Done days",
  unit: "days",
  metric: { aggregate: "done_rate" },
  numberOf: (value) => value?.doneDays ?? null,
};

const sumOfNoEntries = 0;

const sumOf = (value: AggregateValue | undefined) => {
  if (value === undefined) {
    return sumOfNoEntries;
  }
  return typeof value.value === "number" ? value.value : null;
};

const volumeOf = (unit: string | undefined): PinnedMetric => ({
  metricId: volumeKey,
  name: "Volume",
  unit: unit ?? "",
  metric: { aggregate: "sum", field: volumeKey },
  numberOf: sumOf,
});

export const pinnedMetricsOf = (
  fields: readonly TrackerField[]
): readonly PinnedMetric[] => {
  const volume = workoutDerivedFieldsOf(fields).find(
    ({ key }) => key === volumeKey
  );
  return volume === undefined ? [doneDays] : [doneDays, volumeOf(volume.unit)];
};
