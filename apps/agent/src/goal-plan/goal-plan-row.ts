import type { goalPlans } from "./goal-plan-schema.ts";
import type { GoalPlan } from "./goal-plan.ts";

export const toGoalPlan = (row: typeof goalPlans.$inferSelect): GoalPlan => ({
  goalPlanId: row.goalPlanId,
  goal: row.goal,
  why: row.why,
  doneWhen: row.doneWhen,
  nextStep: row.nextStep,
  billyCan: row.billyCan,
  notesTrustLevel: row.notesTrustLevel,
  routineIds: row.routineIds,
  profileEntryIds: row.profileEntryIds,
  state: row.state,
  ...(row.endReason === null ? {} : { endReason: row.endReason }),
  ...(row.webSearch === null ? {} : { webSearch: row.webSearch }),
  ...(row.helpRules.length === 0 ? {} : { helpRules: row.helpRules }),
  version: row.version,
  createdAt: row.createdAt,
  changedAt: row.changedAt,
  ...(row.researchNote === null || row.researchNotedAt === null
    ? {}
    : { research: { note: row.researchNote, notedAt: row.researchNotedAt } }),
});
