import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import { sameTarget, targetTitle } from "../receipt/target-label.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import type { PlannedJobsTarget } from "./planned-jobs-target.ts";

const spokenVerbs = {
  plan_job: "plan",
  change_job: "change",
  stop_job: "cancel",
} as const;

export const targetLabelOf = (target: PlannedJobsTarget): TargetLabel =>
  sameTarget(
    `Planned Job of the goal ${targetTitle(target.plan.goal)}`,
    spokenChange(
      spokenVerbs[target.op],
      `the work for your goal ${targetTitle(target.plan.goal)}`,
      [spokenNameOf(target.plan.goal)]
    )
  );
