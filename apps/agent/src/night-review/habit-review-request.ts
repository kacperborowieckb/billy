import { Schema } from "effect";

import {
  dayKinds,
  followUpGroups,
  followUpHabitKinds,
  partsOfDay,
} from "./follow-up-habit-values.ts";
import { NextOwnerMessageSchema } from "./outcome-review-request.ts";

const ReviewedPatternSchema = Schema.Struct({
  id: Schema.String,
  group: Schema.Literals(followUpGroups),
  when: Schema.String,
  usefulPercent: Schema.NullOr(Schema.Int),
  clearLabels: Schema.Int,
  usefulPercentOfOthers: Schema.NullOr(Schema.Int),
  clearLabelsOfOthers: Schema.Int,
  allowedHabits: Schema.Array(Schema.Literals(followUpHabitKinds)),
});

const ReviewedFollowUpSchema = Schema.Struct({
  sentAt: Schema.String,
  partOfDay: Schema.Literals(partsOfDay),
  dayKind: Schema.Literals(dayKinds),
  label: Schema.Literals(["useful", "not_useful"]),
  text: Schema.optionalKey(Schema.String),
  nextOwnerMessages: Schema.Array(NextOwnerMessageSchema),
});

export type ReviewedFollowUp = typeof ReviewedFollowUpSchema.Type;

export const HabitReviewRequestSchema = Schema.Struct({
  patterns: Schema.Array(ReviewedPatternSchema),
  followUps: Schema.Array(ReviewedFollowUpSchema),
});

export type HabitReviewRequest = typeof HabitReviewRequestSchema.Type;
