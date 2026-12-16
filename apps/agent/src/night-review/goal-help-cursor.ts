import { Schema } from "effect";

const GoalHelpCursorSchema = Schema.Struct({
  windowEndsAt: Schema.String,
  helpId: Schema.String,
});

export type GoalHelpCursor = typeof GoalHelpCursorSchema.Type;

export const goalHelpCursorOf = Schema.decodeUnknownSync(GoalHelpCursorSchema);
