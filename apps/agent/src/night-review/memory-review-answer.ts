import { Schema } from "effect";

import { AskFactSchema } from "./ask-fact-change.ts";
import { CloseLoopSchema } from "./close-loop-change.ts";
import { ReplaceNoteSchema } from "./replace-note-change.ts";
import { SaveFactSchema } from "./save-fact-change.ts";

export const MemoryChangeSchema = Schema.Union([
  SaveFactSchema,
  CloseLoopSchema,
  ReplaceNoteSchema,
  AskFactSchema,
]);

export type MemoryChange = typeof MemoryChangeSchema.Type;

export const MemoryReviewAnswerSchema = Schema.Struct({
  changes: Schema.Array(Schema.Unknown),
});
