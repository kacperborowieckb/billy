import { Schema } from "effect";

import { selfStartedKinds } from "../goal-lesson/goal-lesson-values.ts";
import { NextOwnerMessageSchema } from "./outcome-review-request.ts";

export const ReviewedGoalHelpSchema = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(selfStartedKinds),
  goal: Schema.String,
  sentAt: Schema.String,
  text: Schema.String,
  tapped: Schema.optionalKey(Schema.String),
  nextOwnerMessages: Schema.Array(NextOwnerMessageSchema),
});

export type ReviewedGoalHelp = typeof ReviewedGoalHelpSchema.Type;

export const GoalHelpReviewRequestSchema = Schema.Struct({
  help: ReviewedGoalHelpSchema,
});
