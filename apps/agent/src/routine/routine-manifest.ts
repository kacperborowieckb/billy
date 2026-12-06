import { Schema } from "effect";

import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";
import { CheckInRhythmSchema, dailyRhythm } from "./check-in-rhythm.ts";
import type { CheckInRhythm } from "./check-in-rhythm.ts";
import { PeriodSchema } from "./routine-period.ts";
import type { RoutineStateOn } from "./routine-state.ts";
import { routineStates } from "./routine-values.ts";

export const maxRoutineNameCharacters = 40;

export const nudgeAfterMisses = 2;

export const defaultCheckInConditions = {
  onlyIfNotLogged: true,
  nudge: true,
} as const;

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
}

export const encodeManifest = ({
  trackerIds,
  checkIn,
  stateOn: { state, heldUntil },
}: RoutineManifest) =>
  encodeStoredManifest({
    trackerIds,
    checkIn,
    state,
    ...(heldUntil === undefined ? {} : { heldUntil }),
  });

export const decodeManifest = (text: string): RoutineManifest => {
  const { trackerIds, checkIn, state, heldUntil } = decodeStoredManifest(text);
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
  };
};

export const DoneValuesSchema = Schema.Struct({ done: Schema.Boolean });

export type DoneValues = typeof DoneValuesSchema.Type;

export const DoneValuesJsonSchema = Schema.fromJsonString(DoneValuesSchema);

export const encodeDoneValues = Schema.encodeSync(DoneValuesJsonSchema);

export const decodeDoneValues =
  Schema.decodeUnknownOption(DoneValuesJsonSchema);
