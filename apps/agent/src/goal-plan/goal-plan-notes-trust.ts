import {
  savedText,
  trustLevelOfSavedValues,
} from "../approval/saved-value-trust.ts";
import type { SavingRun } from "../approval/saved-value-trust.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { GoalPlan, GoalPlanContent, PlanNotes } from "./goal-plan.ts";

type PlanText = Partial<Pick<GoalPlanContent, "goal" | keyof PlanNotes>>;

const planNoteKeys = [
  "why",
  "doneWhen",
  "nextStep",
  "billyCan",
] as const satisfies readonly (keyof PlanNotes)[];

const notesOf = (content: PlanText) => planNoteKeys.map((key) => content[key]);

const savedTextsOf = (texts: readonly (string | undefined)[]) =>
  texts.flatMap((text) => (text === undefined ? [] : [savedText(text)]));

const trustOfTexts = (texts: readonly (string | undefined)[], run: SavingRun) =>
  trustLevelOfSavedValues(savedTextsOf(texts), run);

export const writesPlanText = (content: PlanText) =>
  savedTextsOf([content.goal, ...notesOf(content)]).length > 0;

export const trustOfNewPlan = (
  { goal, notes }: { readonly goal: string; readonly notes: PlanNotes },
  run: SavingRun
) => trustOfTexts([goal, ...notesOf(notes)], run);

export const notesTrustAfterChange = (
  plan: Pick<GoalPlan, "goal" | "notesTrustLevel">,
  content: PlanText,
  run: SavingRun
): TrustLevel => {
  const notes = notesOf(content);
  if (trustOfTexts([content.goal, ...notes], run) === "untrusted") {
    return "untrusted";
  }
  const replacesEveryNote = notes.every((note) => note !== undefined);
  return replacesEveryNote
    ? trustOfTexts([content.goal ?? plan.goal, ...notes], run)
    : plan.notesTrustLevel;
};
