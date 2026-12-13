import { Schema } from "effect";

import { SaveFactSchema } from "./save-fact-change.ts";

export const MemoryChangeSchema = Schema.Union([SaveFactSchema]);

export type MemoryChange = typeof MemoryChangeSchema.Type;

export const MemoryReviewAnswerSchema = Schema.Struct({
  changes: Schema.Array(MemoryChangeSchema),
});
