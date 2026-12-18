import {
  savedText,
  trustLevelOfSavedValues,
} from "../approval/saved-value-trust.ts";
import type { SavingRun } from "../approval/saved-value-trust.ts";
import type { TrustLevel } from "../notes/note.ts";
import { PlanNotesSchema } from "./goal-plan.ts";
import type { GoalPlan, PlanNotes } from "./goal-plan.ts";

const planNoteKeys = Object.keys(
  PlanNotesSchema.fields
) as readonly (keyof PlanNotes)[];

const writtenNotesOf = (content: Partial<PlanNotes>) =>
  planNoteKeys.flatMap((key) => {
    const text = content[key];
    return text === undefined ? [] : [savedText(text)];
  });

export const writesNotes = (content: Partial<PlanNotes>) =>
  writtenNotesOf(content).length > 0;

export const trustOfNewNotes = (notes: PlanNotes, run: SavingRun) =>
  trustLevelOfSavedValues(writtenNotesOf(notes), run);

export const notesTrustAfterChange = (
  { notesTrustLevel }: Pick<GoalPlan, "notesTrustLevel">,
  content: Partial<PlanNotes>,
  run: SavingRun
): TrustLevel => {
  const written = writtenNotesOf(content);
  const level = trustLevelOfSavedValues(written, run);
  const replacesEveryNote = written.length === planNoteKeys.length;
  return level === "owner" && !replacesEveryNote ? notesTrustLevel : level;
};
