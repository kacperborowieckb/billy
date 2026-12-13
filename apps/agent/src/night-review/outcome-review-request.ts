import { Schema } from "effect";

import {
  proactiveMessageKinds,
  proactiveOutcomes,
} from "../personal-agent/storage-values.ts";

export const NextOwnerMessageSchema = Schema.Struct({
  sentAt: Schema.String,
  text: Schema.String,
});

export type NextOwnerMessage = typeof NextOwnerMessageSchema.Type;

export const ReviewedProactiveMessageSchema = Schema.Struct({
  id: Schema.String,
  kind: Schema.optionalKey(Schema.Literals(proactiveMessageKinds)),
  sentAt: Schema.String,
  outcome: Schema.Literals(proactiveOutcomes),
  text: Schema.optionalKey(Schema.String),
  nextOwnerMessages: Schema.Array(NextOwnerMessageSchema),
});

export type ReviewedProactiveMessage =
  typeof ReviewedProactiveMessageSchema.Type;

export const OutcomeReviewRequestSchema = Schema.Struct({
  proactiveMessage: ReviewedProactiveMessageSchema,
});

export type OutcomeReviewRequest = typeof OutcomeReviewRequestSchema.Type;
