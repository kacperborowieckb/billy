import { Schema } from "effect";

import { followUpHabitKinds } from "./follow-up-habit-values.ts";

const HabitReviewAnswerSchema = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ habit: Schema.Literal("no_change") }),
    Schema.Struct({
      pattern: Schema.String,
      habit: Schema.Literals(followUpHabitKinds),
    }),
  ])
);

export const decodeHabitReviewAnswer = Schema.decodeUnknownEffect(
  HabitReviewAnswerSchema
);
