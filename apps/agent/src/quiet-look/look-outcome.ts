import type { GoalPlan, GoalPlanContent } from "../goal-plan/goal-plan.ts";
import type { GoalWork } from "../goal-work/goal-work.ts";
import type { NewGoalHelp } from "./goal-help.ts";
import type { LookedGoals } from "./look-goals.ts";
import type { QuietLookResult } from "./quiet-look-values.ts";
import type { LookSubject } from "./quiet-looks.ts";

export type PlanUpdate = Partial<
  Pick<GoalPlanContent, "billyCan" | "nextStep">
>;

export interface LookJob {
  readonly plan: GoalPlan;
  readonly work: GoalWork;
}

export interface LookOutcome {
  readonly result: Extract<
    QuietLookResult,
    "help" | "job_started" | "nothing_new" | "silent"
  >;
  readonly seen: readonly LookSubject[];
  readonly lookedAt?: GoalPlan;
  readonly planUpdate?: PlanUpdate;
  readonly help?: NewGoalHelp;
  readonly job?: LookJob;
}

export interface FinishedLook {
  readonly outcome: LookOutcome;
  readonly goals: LookedGoals;
}
