import { Effect } from "effect";

import type { LabelledRecord } from "../approval/deciding-values.ts";
import type { GoalPlans } from "./goal-plans.ts";

export const goalPlanRecordsOf = (goalPlans: GoalPlans["Service"]) =>
  goalPlans.list.pipe(
    Effect.map((plans): readonly LabelledRecord[] =>
      plans.map(({ goalPlanId, goal }) => ({
        recordId: goalPlanId,
        labels: [goal],
      }))
    )
  );
