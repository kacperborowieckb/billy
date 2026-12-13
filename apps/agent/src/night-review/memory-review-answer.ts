import { Schema } from "effect";

import { AskFactSchema } from "./ask-fact-change.ts";
import { SaveFactSchema } from "./save-fact-change.ts";

export const MemoryChangeSchema = Schema.Union([SaveFactSchema, AskFactSchema]);

export type MemoryChange = typeof MemoryChangeSchema.Type;

export const MemoryReviewAnswerSchema = Schema.Struct({
  changes: Schema.Array(Schema.Unknown),
});
