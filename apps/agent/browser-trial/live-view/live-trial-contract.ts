import { Schema } from "effect";

export const liveTrialRoute = "/live-trial";
export const motionPagePath = "/live-trial/motion";

export const LiveTrialRequestSchema = Schema.Struct({
  jobId: Schema.String,
  origin: Schema.String,
});

export type LiveTrialRequest = typeof LiveTrialRequestSchema.Type;

export const LiveTrialStepSchema = Schema.Struct({
  doing: Schema.String,
  startedAtMillis: Schema.Number,
  endedAtMillis: Schema.Number,
  title: Schema.String,
  elements: Schema.Int,
  textDigest: Schema.String,
});

export const LiveTrialAnswerSchema = Schema.Struct({
  engine: Schema.String,
  openedAfterMillis: Schema.Number,
  steps: Schema.Array(LiveTrialStepSchema),
});

export type LiveTrialAnswer = typeof LiveTrialAnswerSchema.Type;
