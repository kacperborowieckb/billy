import { markUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { GoalPlan } from "./goal-plan.ts";

export const noteForModel = (trustLevel: TrustLevel, note: string) =>
  trustLevel === "untrusted" ? markUntrustedContent(note) : note;

export const listedPlanOf = (plan: GoalPlan) => ({
  goalPlanId: plan.goalPlanId,
  goal: plan.goal,
  state: plan.state,
  ...(plan.endReason === undefined ? {} : { endReason: plan.endReason }),
  why: noteForModel(plan.notesTrustLevel, plan.why),
  doneWhen: noteForModel(plan.notesTrustLevel, plan.doneWhen),
  nextStep: noteForModel(plan.notesTrustLevel, plan.nextStep),
  billyCan: noteForModel(plan.notesTrustLevel, plan.billyCan),
  routineIds: [...plan.routineIds],
  ...(plan.webSearch === undefined ? {} : { webSearch: plan.webSearch }),
});
