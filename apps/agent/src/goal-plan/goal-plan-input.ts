import { Schema } from "effect";

import { selfStartedKinds } from "../goal-lesson/goal-lesson-values.ts";
import { GoalPlanIdField } from "./goal-plan-id-field.ts";
import {
  goalPlanEndReasons,
  goalWebSearchAnswers,
} from "./goal-plan-values.ts";
import { PlanNotesSchema, PlanTextSchema } from "./goal-plan.ts";
import type { GoalPlanChangeOp } from "./goals-tool-names.ts";

const HelpKindsSchema = Schema.Array(Schema.Literals(selfStartedKinds)).pipe(
  Schema.check(Schema.isMinLength(1))
);

const goalPlanId = Schema.optionalKey(GoalPlanIdField);

const ownerSaid = Schema.optionalKey(Schema.String);

const planFields = {
  goal: Schema.optionalKey(PlanTextSchema),
  why: Schema.optionalKey(PlanNotesSchema.fields.why),
  doneWhen: Schema.optionalKey(PlanNotesSchema.fields.doneWhen),
  nextStep: Schema.optionalKey(PlanNotesSchema.fields.nextStep),
  billyCan: Schema.optionalKey(PlanNotesSchema.fields.billyCan),
  routineIds: Schema.optionalKey(Schema.Array(Schema.String)),
};

const changeFields = {
  goalPlanId,
  ...planFields,
  webSearch: Schema.optionalKey(Schema.Literals(goalWebSearchAnswers)),
  stopHelp: Schema.optionalKey(HelpKindsSchema),
  startHelpAgain: Schema.optionalKey(HelpKindsSchema),
  ownerSaid,
};

const endFields = {
  goalPlanId,
  reason: Schema.optionalKey(Schema.Literals(goalPlanEndReasons)),
  ownerSaid,
};

const EveryField = Schema.Struct({ ...changeFields, ...endFields });

export type GoalPlanCall = typeof EveryField.Type & {
  readonly op: GoalPlanChangeOp;
};

export const goalPlanInputs = {
  start: Schema.Struct({ op: Schema.Literal("start"), ...planFields }),
  change: Schema.Struct({ op: Schema.Literal("change"), ...changeFields }),
  pause: Schema.Struct({
    op: Schema.Literal("pause"),
    goalPlanId,
    ownerSaid,
  }),
  continue: Schema.Struct({
    op: Schema.Literal("continue"),
    goalPlanId,
    ownerSaid,
  }),
  end: Schema.Struct({ op: Schema.Literal("end"), ...endFields }),
} as const satisfies Record<
  GoalPlanChangeOp,
  Schema.Codec<GoalPlanCall, unknown>
>;
