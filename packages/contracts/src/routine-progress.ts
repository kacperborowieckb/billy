import { Schema } from "effect";

export const minimumTrendPoints = 2;

export const ReadProgressFrameSchema = Schema.TaggedStruct("ReadProgress", {});

export const MetricWindowSchema = Schema.Struct({
  label: Schema.String,
  values: Schema.Array(Schema.Finite).pipe(
    Schema.check(Schema.isMinLength(minimumTrendPoints))
  ),
  delta: Schema.String,
});

export type MetricWindow = typeof MetricWindowSchema.Type;

export const PinnedMetricViewSchema = Schema.Struct({
  metricId: Schema.String,
  name: Schema.String,
  unit: Schema.String,
  windows: Schema.Array(MetricWindowSchema).pipe(
    Schema.check(Schema.isMinLength(1))
  ),
});

export type PinnedMetricView = typeof PinnedMetricViewSchema.Type;

export const routineProgressStates = ["active", "paused", "held"] as const;

export const RoutineProgressSchema = Schema.Struct({
  routineId: Schema.String,
  name: Schema.String,
  state: Schema.Literals(routineProgressStates),
  heldUntil: Schema.optionalKey(Schema.String),
  metrics: Schema.Array(PinnedMetricViewSchema),
});

export type RoutineProgress = typeof RoutineProgressSchema.Type;

export const ProgressFrameSchema = Schema.TaggedStruct("Progress", {
  routines: Schema.Array(RoutineProgressSchema),
});

export type ProgressFrame = typeof ProgressFrameSchema.Type;
