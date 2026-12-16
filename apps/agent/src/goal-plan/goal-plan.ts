import { Schema } from "effect";

import { HelpRuleSchema } from "../goal-lesson/help-rule.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";
import {
  goalPlanEndReasons,
  goalPlanStates,
  goalWebSearchRules,
  maxPlanTextCharacters,
} from "./goal-plan-values.ts";
import type { GoalResearchNote } from "./goal-plan-values.ts";

export const PlanTextSchema = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/\S/u),
    Schema.isMaxLength(maxPlanTextCharacters)
  )
);

export const PlanNotesSchema = Schema.Struct({
  why: PlanTextSchema,
  doneWhen: PlanTextSchema,
  nextStep: PlanTextSchema,
  billyCan: PlanTextSchema,
});

export type PlanNotes = typeof PlanNotesSchema.Type;

export const GoalPlanContentSchema = Schema.Struct({
  goal: Schema.String,
  why: Schema.String,
  doneWhen: Schema.String,
  nextStep: Schema.String,
  billyCan: Schema.String,
  notesTrustLevel: Schema.Literals(trustLevels),
  routineIds: Schema.Array(Schema.String),
  state: Schema.Literals(goalPlanStates),
  endReason: Schema.optionalKey(Schema.Literals(goalPlanEndReasons)),
  webSearch: Schema.optionalKey(Schema.Literals(goalWebSearchRules)),
  helpRules: Schema.optionalKey(Schema.Array(HelpRuleSchema)),
});

export type GoalPlanContent = typeof GoalPlanContentSchema.Type;

export interface GoalPlan extends GoalPlanContent {
  readonly goalPlanId: string;
  readonly profileEntryIds: readonly string[];
  readonly version: number;
  readonly createdAt: string;
  readonly changedAt: string;
  readonly research?: {
    readonly note: GoalResearchNote;
    readonly notedAt: string;
  };
}

export const contentOfPlan = ({
  goal,
  why,
  doneWhen,
  nextStep,
  billyCan,
  notesTrustLevel,
  routineIds,
  state,
  endReason,
  webSearch,
  helpRules,
}: GoalPlanContent): GoalPlanContent => ({
  goal,
  why,
  doneWhen,
  nextStep,
  billyCan,
  notesTrustLevel,
  routineIds,
  state,
  ...(endReason === undefined ? {} : { endReason }),
  ...(webSearch === undefined ? {} : { webSearch }),
  ...(helpRules === undefined ? {} : { helpRules }),
});

export const stoppedContentOf = (
  content: GoalPlanContent
): GoalPlanContent => ({
  ...contentOfPlan(content),
  state: "ended",
  endReason: "stopped",
});
