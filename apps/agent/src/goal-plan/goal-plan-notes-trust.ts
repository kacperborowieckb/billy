import {
  savedText,
  trustLevelOfSavedValues,
} from "../approval/saved-value-trust.ts";
import type { SavingRun } from "../approval/saved-value-trust.ts";
import type { TrustLevel } from "../notes/note.ts";
import { PlanNotesSchema } from "./goal-plan.ts";
import type { GoalPlan, GoalPlanContent, PlanNotes } from "./goal-plan.ts";

type PlanTextKey = "goal" | keyof PlanNotes;

type PlanText = Partial<Pick<GoalPlanContent, PlanTextKey>>;

const planNoteKeys = Object.keys(
  PlanNotesSchema.fields
) as readonly (keyof PlanNotes)[];

const planTextKeys: readonly PlanTextKey[] = ["goal", ...planNoteKeys];

const writtenOf = (content: PlanText, keys: readonly PlanTextKey[]) =>
  keys.flatMap((key) => {
    const text = content[key];
    return text === undefined ? [] : [savedText(text)];
  });

export const writesPlanText = (content: PlanText) =>
  writtenOf(content, planTextKeys).length > 0;

export const trustOfNewPlan = (
  { goal, notes }: { readonly goal: string; readonly notes: PlanNotes },
  run: SavingRun
) => trustLevelOfSavedValues(writtenOf({ goal, ...notes }, planTextKeys), run);

export const notesTrustAfterChange = (
  { notesTrustLevel }: Pick<GoalPlan, "notesTrustLevel">,
  content: PlanText,
  run: SavingRun
): TrustLevel => {
  const level = trustLevelOfSavedValues(writtenOf(content, planTextKeys), run);
  const replacesEveryNote =
    writtenOf(content, planNoteKeys).length === planNoteKeys.length;
  return level === "owner" && !replacesEveryNote ? notesTrustLevel : level;
};
