import { Schema } from "effect";

import { PlanTextSchema } from "../goal-plan/goal-plan.ts";
import {
  maxHelpResultCharacters,
  maxHelpTextCharacters,
} from "./quiet-look-values.ts";

const textUpTo = (maxCharacters: number) =>
  Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u), Schema.isMaxLength(maxCharacters))
  );

export const decodeWeighAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      goal: Schema.NullOr(Schema.String),
      news: Schema.Array(Schema.String),
    })
  )
);

export const decodeTopicAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      topic: Schema.Literals(["health", "money", "relationship", "other"]),
    })
  )
);

export const decodeRepeatAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ repeats: Schema.Boolean }))
);

const planUpdateFields = {
  nextStep: Schema.optionalKey(PlanTextSchema),
  billyCan: Schema.optionalKey(PlanTextSchema),
};

const helpText = textUpTo(maxHelpTextCharacters);

const WorkAnswerSchema = Schema.Union([
  Schema.Struct({
    outcome: Schema.Literals(["silent", "needs_web_search"]),
    ...planUpdateFields,
  }),
  Schema.Struct({
    outcome: Schema.Literal("result"),
    text: helpText,
    result: textUpTo(maxHelpResultCharacters),
    urgent: Schema.Boolean,
    ...planUpdateFields,
  }),
  Schema.Struct({
    outcome: Schema.Literal("question"),
    text: helpText,
    urgent: Schema.Boolean,
    ...planUpdateFields,
  }),
]);

export type WorkAnswer = typeof WorkAnswerSchema.Type;

export const decodeWorkAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(WorkAnswerSchema)
);
