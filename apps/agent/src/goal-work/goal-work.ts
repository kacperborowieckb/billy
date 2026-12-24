import { Schema } from "effect";

import { goalJobKinds } from "../goal-lesson/goal-lesson-values.ts";

export const GoalWorkSchema = Schema.Struct({
  kind: Schema.Literals(goalJobKinds),
  doneWhen: Schema.String,
  privateWords: Schema.Array(Schema.String),
});

export type GoalWork = typeof GoalWorkSchema.Type;
