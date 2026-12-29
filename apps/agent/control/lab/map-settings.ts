import { Schema } from "effect";

export const MapSettingsJson = Schema.fromJsonString(
  Schema.Struct({
    webSearchIsOn: Schema.Boolean,
    tasksWithToolReferences: Schema.Array(Schema.String),
  })
);

export type MapSettings = typeof MapSettingsJson.Type;
