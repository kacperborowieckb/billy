import { Schema } from "effect";

const OutcomeCursorSchema = Schema.Struct({
  windowEndsAt: Schema.String,
  eventId: Schema.String,
});

export type OutcomeCursor = typeof OutcomeCursorSchema.Type;

export const outcomeCursorOf = Schema.decodeUnknownSync(OutcomeCursorSchema);
