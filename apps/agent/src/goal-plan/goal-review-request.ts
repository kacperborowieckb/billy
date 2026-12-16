import { Schema } from "effect";

import {
  ReviewedMessageSchema,
  ReviewedProfileFactSchema,
} from "../night-review/memory-review-request.ts";
import { goalPlanStates } from "./goal-plan-values.ts";

export const ReviewedRoutineSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  numbers: Schema.optionalKey(
    Schema.Struct({
      streak: Schema.Number,
      doneThisWeek: Schema.Number,
      daysThisWeek: Schema.Number,
    })
  ),
});

export type ReviewedRoutine = typeof ReviewedRoutineSchema.Type;

export const ReviewedPlanSchema = Schema.Struct({
  id: Schema.String,
  goal: Schema.String,
  doneWhen: Schema.optionalKey(Schema.String),
  state: Schema.Literals(goalPlanStates),
  routines: Schema.Array(Schema.String),
});

export const GoalReviewRequestSchema = Schema.Struct({
  profileFacts: Schema.Array(ReviewedProfileFactSchema),
  ownerMessages: Schema.Array(ReviewedMessageSchema),
  plans: Schema.Array(ReviewedPlanSchema),
  routines: Schema.Array(ReviewedRoutineSchema),
});

export type GoalReviewRequest = typeof GoalReviewRequestSchema.Type;
