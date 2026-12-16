import { Schema } from "effect";

import { goalJobKinds } from "../goal-lesson/goal-lesson-values.ts";
import type { GoalJobKind } from "../goal-lesson/goal-lesson-values.ts";

export const GoalWorkSchema = Schema.Struct({
  kind: Schema.optionalKey(Schema.Literals(goalJobKinds)),
  request: Schema.String,
  privateWords: Schema.Array(Schema.String),
  hiddenHelp: Schema.Array(Schema.String),
  timeZone: Schema.String,
});

export type GoalWork = typeof GoalWorkSchema.Type;

export const kindOfGoalWork = ({ kind }: Pick<GoalWork, "kind">): GoalJobKind =>
  kind ?? "research";

export interface GoalJobOffer {
  readonly kind: GoalJobKind;
  readonly offersWatch: boolean;
}
