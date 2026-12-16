import { Schema } from "effect";

import {
  goalPlanEndReasons,
  goalWebSearchAnswers,
} from "./goal-plan-values.ts";
import { PlanNotesSchema, PlanTextSchema } from "./goal-plan.ts";

export const GoalPlanInput = Schema.Struct({
  op: Schema.Literals(["list", "start", "change", "pause", "continue", "end"]),
  goalPlanId: Schema.optionalKey(Schema.String),
  goal: Schema.optionalKey(PlanTextSchema),
  why: Schema.optionalKey(PlanNotesSchema.fields.why),
  doneWhen: Schema.optionalKey(PlanNotesSchema.fields.doneWhen),
  nextStep: Schema.optionalKey(PlanNotesSchema.fields.nextStep),
  billyCan: Schema.optionalKey(PlanNotesSchema.fields.billyCan),
  routineIds: Schema.optionalKey(Schema.Array(Schema.String)),
  reason: Schema.optionalKey(Schema.Literals(goalPlanEndReasons)),
  webSearch: Schema.optionalKey(Schema.Literals(goalWebSearchAnswers)),
  ownerSaid: Schema.optionalKey(Schema.String),
});

export type GoalPlanCall = typeof GoalPlanInput.Type;
