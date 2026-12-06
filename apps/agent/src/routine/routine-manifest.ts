import { Schema } from "effect";

import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";

export const maxRoutineNameCharacters = 40;

export const RoutineManifestSchema = Schema.Struct({
  trackerIds: Schema.Array(Schema.String),
  checkIn: Schema.Struct({
    scheduleId: Schema.String,
    time: LocalClockTimeSchema,
  }),
});

export type RoutineManifest = typeof RoutineManifestSchema.Type;

export const RoutineManifestJsonSchema = Schema.fromJsonString(
  RoutineManifestSchema
);

export const encodeManifest = Schema.encodeSync(RoutineManifestJsonSchema);

export const decodeManifest = Schema.decodeUnknownSync(
  RoutineManifestJsonSchema
);

export const DoneValuesSchema = Schema.Struct({ done: Schema.Boolean });

export type DoneValues = typeof DoneValuesSchema.Type;

export const DoneValuesJsonSchema = Schema.fromJsonString(DoneValuesSchema);

export const encodeDoneValues = Schema.encodeSync(DoneValuesJsonSchema);

export const decodeDoneValues =
  Schema.decodeUnknownOption(DoneValuesJsonSchema);
