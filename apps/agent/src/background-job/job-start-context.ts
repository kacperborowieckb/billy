import { Schema } from "effect";

import { GoalWorkSchema } from "../goal-work/goal-work.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";

const JobWakeDataSchema = Schema.Struct({
  source: Schema.String,
  trustLevel: Schema.Literals(trustLevels),
  text: Schema.String,
});

export type JobWakeData = typeof JobWakeDataSchema.Type;

const PlannedTaskSchema = Schema.Struct({
  trustLevel: Schema.Literals(trustLevels),
  text: Schema.String,
});

export type PlannedTask = typeof PlannedTaskSchema.Type;

const EarlierResultSchema = Schema.Struct({
  fileId: Schema.String,
  name: Schema.String,
});

export type EarlierResult = typeof EarlierResultSchema.Type;

const PageUpdateGoalSchema = Schema.Struct({
  pageId: Schema.String,
  source: Schema.String,
  fields: Schema.String,
  laterWords: Schema.optionalKey(Schema.Array(Schema.String)),
  cutInCall: Schema.optionalKey(Schema.String),
});

export const JobStartContextSchema = Schema.Struct({
  goal: Schema.String,
  earlierOwnerMessages: Schema.optionalKey(Schema.Array(Schema.String)),
  messageEventIds: Schema.optionalKey(Schema.Array(Schema.String)),
  earlierResults: Schema.optionalKey(Schema.Array(EarlierResultSchema)),
  forwards: Schema.Array(Schema.String),
  fileIds: Schema.Array(Schema.String),
  wakeData: Schema.optionalKey(Schema.Array(JobWakeDataSchema)),
  alertText: Schema.optionalKey(Schema.String),
  plannedTask: Schema.optionalKey(PlannedTaskSchema),
  goalWork: Schema.optionalKey(GoalWorkSchema),
  pageUpdate: Schema.optionalKey(PageUpdateGoalSchema),
});

export type JobStartContext = typeof JobStartContextSchema.Type;

const StartContextJson = Schema.fromJsonString(JobStartContextSchema);

export const encodeStartContext = Schema.encodeSync(StartContextJson);

export const decodeStartContext = Schema.decodeUnknownSync(StartContextJson);
