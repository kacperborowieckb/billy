import {
  savedText,
  trustLevelOfSavedValues,
} from "../approval/saved-value-trust.ts";
import type { SavingRun } from "../approval/saved-value-trust.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { GoalPlan, GoalPlanContent, PlanNotes } from "./goal-plan.ts";

type PlanText = Partial<Pick<GoalPlanContent, "goal" | keyof PlanNotes>>;

interface PlanChange {
  readonly content: PlanText;
  readonly ownerSaid: string;
}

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

const restoresOwnerTrust = (
  { goal }: Pick<GoalPlan, "goal">,
  { content, ownerSaid }: PlanChange,
  run: SavingRun
) =>
  notesOf(content).every((note) => note !== undefined) &&
  trustOfTexts([content.goal ?? goal, ownerSaid], run) === "owner";

export const notesTrustAfterChange = (
  plan: Pick<GoalPlan, "goal" | "notesTrustLevel">,
  change: PlanChange,
  run: SavingRun
): TrustLevel => {
  const { content } = change;
  if (trustOfTexts([content.goal, ...notesOf(content)], run) === "untrusted") {
    return "untrusted";
  }
  return plan.notesTrustLevel === "owner" ||
    restoresOwnerTrust(plan, change, run)
    ? "owner"
    : "untrusted";
};
