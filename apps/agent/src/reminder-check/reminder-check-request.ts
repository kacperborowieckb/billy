import { Schema } from "effect";

import {
  ReviewedMessageSchema,
  ReviewedProfileFactSchema,
} from "../night-review/memory-review-request.ts";

export const ReminderCheckRequestSchema = Schema.Struct({
  reminder: Schema.Struct({
    text: Schema.String,
    due: Schema.String,
    repeats: Schema.Boolean,
  }),
  now: Schema.String,
  notes: Schema.Array(Schema.String),
  profileFacts: Schema.Array(ReviewedProfileFactSchema.fields.text),
  ownerMessages: Schema.Array(ReviewedMessageSchema),
});

export type ReminderCheckRequest = typeof ReminderCheckRequestSchema.Type;

export const encodeReminderCheckRequest = Schema.encodeSync(
  Schema.fromJsonString(ReminderCheckRequestSchema)
);
