import { Schema } from "effect";

export const ReviewedMessageSchema = Schema.Struct({
  id: Schema.String,
  sentAt: Schema.String,
  text: Schema.String,
  earlierReply: Schema.optionalKey(Schema.String),
});

export type ReviewedMessage = typeof ReviewedMessageSchema.Type;

export const ReviewedNoteSchema = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  url: Schema.optionalKey(Schema.String),
  keptAt: Schema.String,
  changedAt: Schema.optionalKey(Schema.String),
});

export type ReviewedNote = typeof ReviewedNoteSchema.Type;

export const NoteComparisonSchema = Schema.Struct({
  note: Schema.String,
  similarNotes: Schema.Array(Schema.String),
});

export const ReviewedProfileFactSchema = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
});

export const ReviewedOpenLoopSchema = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  kind: Schema.String,
  due: Schema.optionalKey(Schema.String),
});

export const MemoryReviewRequestSchema = Schema.Struct({
  ownerMessages: Schema.Array(ReviewedMessageSchema),
  notes: Schema.Array(ReviewedNoteSchema),
  noteComparisons: Schema.Array(NoteComparisonSchema),
  openLoops: Schema.Array(ReviewedOpenLoopSchema),
  profileFacts: Schema.Array(ReviewedProfileFactSchema),
  undoneFacts: Schema.Array(Schema.String),
});

export type MemoryReviewRequest = typeof MemoryReviewRequestSchema.Type;
