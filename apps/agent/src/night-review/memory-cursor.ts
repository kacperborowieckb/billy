import { Schema } from "effect";

const NotePositionSchema = Schema.Struct({
  checkedAt: Schema.String,
  noteId: Schema.String,
});

const MemoryCursorSchema = Schema.Struct({
  messages: Schema.Int,
  notes: Schema.optionalKey(NotePositionSchema),
});

export type MemoryCursor = typeof MemoryCursorSchema.Type;

export const memoryCursorOf = Schema.decodeUnknownSync(MemoryCursorSchema);
