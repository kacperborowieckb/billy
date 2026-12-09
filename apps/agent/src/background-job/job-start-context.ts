import { Schema } from "effect";

export const JobStartContextSchema = Schema.Struct({
  goal: Schema.String,
  forwards: Schema.Array(Schema.String),
  fileIds: Schema.Array(Schema.String),
});

export type JobStartContext = typeof JobStartContextSchema.Type;

const StartContextJson = Schema.fromJsonString(JobStartContextSchema);

export const encodeStartContext = Schema.encodeSync(StartContextJson);

export const decodeStartContext = Schema.decodeUnknownSync(StartContextJson);
