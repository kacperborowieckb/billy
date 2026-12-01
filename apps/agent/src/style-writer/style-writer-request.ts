import { Schema } from "effect";

import { profileEntrySources } from "../personal-agent/storage-values.ts";

export const ReplyFactsSchema = Schema.Struct({
  characters: Schema.Int,
  lines: Schema.Int,
  emoji: Schema.Int,
  tools: Schema.Array(Schema.String),
});

export type ReplyFacts = typeof ReplyFactsSchema.Type;

export const StyleWriterMessageSchema = Schema.Struct({
  text: Schema.String,
  current: Schema.Boolean,
  reply: Schema.optionalKey(ReplyFactsSchema),
});

export type StyleWriterMessage = typeof StyleWriterMessageSchema.Type;

export const StyleWriterRequestSchema = Schema.Struct({
  ownerMessages: Schema.Array(StyleWriterMessageSchema),
  styleRules: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      source: Schema.Literals(profileEntrySources),
      text: Schema.String,
    })
  ),
});

export type StyleWriterRequest = typeof StyleWriterRequestSchema.Type;
