import { Schema } from "effect";

import { goalJobKinds } from "../goal-lesson/goal-lesson-values.ts";

const GoalToChooseSchema = Schema.Struct({
  id: Schema.String,
  goal: Schema.String,
  why: Schema.String,
  doneWhen: Schema.String,
  nextStep: Schema.String,
  billyCan: Schema.String,
  mayGet: Schema.Array(Schema.Literals(goalJobKinds)),
  earlierWork: Schema.optionalKey(Schema.Array(Schema.String)),
});

export const GoalChoiceRequestSchema = Schema.Struct({
  now: Schema.String,
  goals: Schema.Array(GoalToChooseSchema),
  news: Schema.Array(
    Schema.Struct({ goal: Schema.String, text: Schema.String })
  ),
  earlierHelp: Schema.Array(
    Schema.Struct({
      goal: Schema.String,
      text: Schema.String,
      answer: Schema.optionalKey(Schema.String),
    })
  ),
});

export const encodeGoalChoiceRequest = Schema.encodeSync(
  Schema.fromJsonString(GoalChoiceRequestSchema)
);

const JobForGoalSchema = Schema.Struct({
  goal: Schema.String,
  help: Schema.Literals(goalJobKinds),
  privateWords: Schema.Array(Schema.String),
});

export type JobForGoal = typeof JobForGoalSchema.Type;

export const GoalChoiceAnswerSchema = Schema.Struct({
  jobs: Schema.Array(JobForGoalSchema),
});

export const decodeGoalChoiceAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(GoalChoiceAnswerSchema)
);
