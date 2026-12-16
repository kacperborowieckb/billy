import { Schema } from "effect";

import { goalJobKinds } from "../goal-lesson/goal-lesson-values.ts";

const GoalOfRequestSchema = Schema.Struct({
  id: Schema.String,
  goal: Schema.String,
  why: Schema.String,
  doneWhen: Schema.String,
  nextStep: Schema.String,
  billyCan: Schema.String,
  research: Schema.optionalKey(Schema.String),
});

const EarlierHelpSchema = Schema.Struct({
  text: Schema.String,
  answer: Schema.optionalKey(Schema.String),
});

export const ResearchPickRequestSchema = Schema.Struct({
  now: Schema.String,
  goals: Schema.Array(
    Schema.Struct({
      ...GoalOfRequestSchema.fields,
      mayGet: Schema.Array(Schema.Literals(goalJobKinds)),
    })
  ),
  news: Schema.Array(
    Schema.Struct({ goal: Schema.String, text: Schema.String })
  ),
  earlierHelp: Schema.Array(
    Schema.Struct({ goal: Schema.String, ...EarlierHelpSchema.fields })
  ),
});

export const encodeResearchPickRequest = Schema.encodeSync(
  Schema.fromJsonString(ResearchPickRequestSchema)
);

export const GoalJobRequestSchema = Schema.Struct({
  now: Schema.String,
  timeZone: Schema.String,
  goal: GoalOfRequestSchema,
  earlierHelp: Schema.Array(EarlierHelpSchema),
  smallerTry: Schema.Boolean,
});

export const encodeGoalJobRequest = Schema.encodeSync(
  Schema.fromJsonString(GoalJobRequestSchema)
);

export const decodeResearchPickAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      goal: Schema.NullOr(Schema.String),
      help: Schema.optionalKey(Schema.NullOr(Schema.Literals(goalJobKinds))),
      privateWords: Schema.Array(Schema.String),
    })
  )
);
