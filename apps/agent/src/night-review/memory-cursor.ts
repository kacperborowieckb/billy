import { Schema } from "effect";

const MemoryCursorSchema = Schema.Struct({ messages: Schema.Int });

export type MemoryCursor = typeof MemoryCursorSchema.Type;

export const memoryCursorOf = Schema.decodeUnknownSync(MemoryCursorSchema);
