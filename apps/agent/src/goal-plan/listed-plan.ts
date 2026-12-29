import { textForModel } from "../notes/note.ts";
import type { GoalPlan } from "./goal-plan.ts";

export const listedPlanOf = (plan: GoalPlan) => ({
  goalPlanId: plan.goalPlanId,
  goal: plan.goal,
  state: plan.state,
  ...(plan.endReason === undefined ? {} : { endReason: plan.endReason }),
  why: textForModel(plan.notesTrustLevel, plan.why),
  doneWhen: textForModel(plan.notesTrustLevel, plan.doneWhen),
  nextStep: textForModel(plan.notesTrustLevel, plan.nextStep),
  billyCan: textForModel(plan.notesTrustLevel, plan.billyCan),
  routineIds: [...plan.routineIds],
  ...(plan.webSearch === undefined ? {} : { webSearch: plan.webSearch }),
});
