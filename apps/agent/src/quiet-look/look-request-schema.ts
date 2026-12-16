import { Schema } from "effect";

import { goalHelpAnswers, goalHelpOutcomes } from "./quiet-look-values.ts";

const GoalSchema = Schema.Struct({
  id: Schema.String,
  goal: Schema.String,
  why: Schema.String,
  doneWhen: Schema.String,
  nextStep: Schema.String,
  billyCan: Schema.String,
});

const NewsSchema = Schema.Struct({
  id: Schema.String,
  about: Schema.Literals(["goal", "answer", "event", "task"]),
  goal: Schema.optionalKey(Schema.String),
  text: Schema.String,
  when: Schema.optionalKey(Schema.String),
});

export const WeighRequestSchema = Schema.Struct({
  now: Schema.String,
  goals: Schema.Array(GoalSchema),
  news: Schema.Array(NewsSchema),
});

export const webSearchAccesses = [
  "allowed",
  "ask_first",
  "not_allowed",
] as const;

export type WebSearchAccess = (typeof webSearchAccesses)[number];

export const WorkRequestSchema = Schema.Struct({
  now: Schema.String,
  goal: GoalSchema,
  news: Schema.Array(NewsSchema),
  earlierHelp: Schema.Array(
    Schema.Struct({
      text: Schema.String,
      answer: Schema.optionalKey(
        Schema.Literals([...goalHelpAnswers, ...goalHelpOutcomes])
      ),
    })
  ),
  webSearch: Schema.Literals(webSearchAccesses),
  smallerTry: Schema.Boolean,
});

const RepeatRequestSchema = Schema.Struct({
  help: Schema.Struct({
    text: Schema.String,
    result: Schema.optionalKey(Schema.String),
  }),
  earlierHelp: Schema.Array(Schema.String),
});

export const encodeRepeatRequest = Schema.encodeSync(
  Schema.fromJsonString(RepeatRequestSchema)
);

export const encodeWeighRequest = Schema.encodeSync(
  Schema.fromJsonString(WeighRequestSchema)
);

export const encodeWorkRequest = Schema.encodeSync(
  Schema.fromJsonString(WorkRequestSchema)
);
