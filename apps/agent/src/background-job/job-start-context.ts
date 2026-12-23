import { Schema } from "effect";

import { GoalWorkSchema } from "../goal-job/goal-work.ts";

export const JobStartContextSchema = Schema.Struct({
  goal: Schema.String,
  earlierOwnerMessages: Schema.optionalKey(Schema.Array(Schema.String)),
  forwards: Schema.Array(Schema.String),
  fileIds: Schema.Array(Schema.String),
  goalWork: Schema.optionalKey(GoalWorkSchema),
});

export type JobStartContext = typeof JobStartContextSchema.Type;

const StartContextJson = Schema.fromJsonString(JobStartContextSchema);

export const encodeStartContext = Schema.encodeSync(StartContextJson);

export const decodeStartContext = Schema.decodeUnknownSync(StartContextJson);
