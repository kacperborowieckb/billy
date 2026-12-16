import { Schema } from "effect";

export const GoalWorkSchema = Schema.Struct({
  request: Schema.String,
  privateWords: Schema.Array(Schema.String),
  hiddenHelp: Schema.Array(Schema.String),
  timeZone: Schema.String,
});

export type GoalWork = typeof GoalWorkSchema.Type;
