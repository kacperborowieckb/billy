import type { GoalJobKind } from "../goal-lesson/goal-lesson-values.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { mayNotUseWebSearch } from "../goal-plan/goal-web-search.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";

export type PlanningBar =
  | "goal_not_active"
  | "waits_for_first_brief"
  | "notes_not_trusted"
  | "no_web_search"
  | "help_stopped";

type PlanOfGate = Pick<
  GoalPlan,
  "notesTrustLevel" | "state" | "waitsForFirstBrief" | "webSearch"
>;

export const planningBarOf = (
  plan: PlanOfGate,
  openKinds: readonly GoalJobKind[]
): PlanningBar | undefined => {
  if (plan.state !== "active") {
    return "goal_not_active";
  }
  if (plan.waitsForFirstBrief) {
    return "waits_for_first_brief";
  }
  if (plan.notesTrustLevel !== "owner") {
    return "notes_not_trusted";
  }
  if (mayNotUseWebSearch(plan.webSearch)) {
    return "no_web_search";
  }
  return openKinds.length === 0 ? "help_stopped" : undefined;
};

export const wakeReasonOfBar = {
  goal_not_active: "subject_changed",
  waits_for_first_brief: "waits_for_owner",
  notes_not_trusted: "not_trusted",
  no_web_search: "no_consent",
  help_stopped: "no_consent",
} as const satisfies Record<PlanningBar, WakeReason>;
