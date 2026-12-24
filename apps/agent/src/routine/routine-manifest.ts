import { Schema } from "effect";

import { CoachingLevelSchema } from "../coaching/coaching-level.ts";
import type { CoachingLevel } from "../coaching/coaching-level.ts";
import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";
import { CheckInRhythmSchema, dailyRhythm } from "./check-in-rhythm.ts";
import type { CheckInRhythm } from "./check-in-rhythm.ts";
import { PinnedMetricSchema } from "./pinned-metric.ts";
import type { PinnedMetric } from "./pinned-metric.ts";
import { PeriodSchema } from "./routine-period.ts";
import type { RoutineStateOn } from "./routine-state.ts";
import { routineStates } from "./routine-values.ts";

export const maxRoutineNameCharacters = 40;

export const nudgeAfterMisses = 2;

export const defaultCheckInConditions = {
  onlyIfNotLogged: true,
  nudge: true,
} as const;

export const WeeklyTargetSchema = Schema.Struct({
  perWeek: Schema.Finite.pipe(Schema.check(Schema.isGreaterThan(0))),
  field: Schema.optionalKey(Schema.String),
  effectiveFrom: Schema.String,
});

export type WeeklyTarget = typeof WeeklyTargetSchema.Type;

const StoredManifestSchema = Schema.Struct({
  trackerIds: Schema.Array(Schema.String),
  checkIn: Schema.Struct({
    scheduleId: Schema.String,
    time: LocalClockTimeSchema,
    rhythm: Schema.optionalKey(CheckInRhythmSchema),
    onlyIfNotLogged: Schema.optionalKey(Schema.Boolean),
    nudge: Schema.optionalKey(Schema.Boolean),
  }),
  state: Schema.optionalKey(Schema.Literals(routineStates)),
  heldUntil: Schema.optionalKey(PeriodSchema),
  target: Schema.optionalKey(WeeklyTargetSchema),
  coachingLevel: Schema.optionalKey(CoachingLevelSchema),
  pinnedMetrics: Schema.optionalKey(Schema.Array(PinnedMetricSchema)),
});

const StoredManifestJsonSchema = Schema.fromJsonString(StoredManifestSchema);

const encodeStoredManifest = Schema.encodeSync(StoredManifestJsonSchema);

const decodeStoredManifest = Schema.decodeUnknownSync(StoredManifestJsonSchema);

export interface CheckInSettings {
  readonly scheduleId: string;
  readonly time: string;
  readonly rhythm: CheckInRhythm;
  readonly onlyIfNotLogged: boolean;
  readonly nudge: boolean;
}

export type NewCheckIn = Omit<CheckInSettings, "scheduleId">;

export interface RoutineManifest {
  readonly trackerIds: readonly string[];
  readonly checkIn: CheckInSettings;
  readonly stateOn: RoutineStateOn;
  readonly target?: WeeklyTarget | undefined;
  readonly coachingLevel?: CoachingLevel | undefined;
  readonly pinnedMetrics?: readonly PinnedMetric[] | undefined;
}

export const encodeManifest = ({
  trackerIds,
  checkIn,
  stateOn: { state, heldUntil },
  target,
  coachingLevel,
  pinnedMetrics,
}: RoutineManifest) =>
  encodeStoredManifest({
    trackerIds,
    checkIn,
    state,
    ...(heldUntil === undefined ? {} : { heldUntil }),
    ...(target === undefined ? {} : { target }),
    ...(coachingLevel === undefined ? {} : { coachingLevel }),
    ...(pinnedMetrics === undefined ? {} : { pinnedMetrics }),
  });

export const decodeManifest = (text: string): RoutineManifest => {
  const {
    trackerIds,
    checkIn,
    state,
    heldUntil,
    target,
    coachingLevel,
    pinnedMetrics,
  } = decodeStoredManifest(text);
  return {
    trackerIds,
    checkIn: {
      scheduleId: checkIn.scheduleId,
      time: checkIn.time,
      rhythm: checkIn.rhythm ?? dailyRhythm,
      onlyIfNotLogged:
        checkIn.onlyIfNotLogged ?? defaultCheckInConditions.onlyIfNotLogged,
      nudge: checkIn.nudge ?? defaultCheckInConditions.nudge,
    },
    stateOn: { state: state ?? "active", heldUntil },
    target,
    coachingLevel,
    pinnedMetrics,
  };
};

export const DoneValuesSchema = Schema.Struct({ done: Schema.Boolean });

export type DoneValues = typeof DoneValuesSchema.Type;

export const DoneValuesJsonSchema = Schema.fromJsonString(DoneValuesSchema);

export const encodeDoneValues = Schema.encodeSync(DoneValuesJsonSchema);

export const decodeDoneValues =
  Schema.decodeUnknownOption(DoneValuesJsonSchema);
