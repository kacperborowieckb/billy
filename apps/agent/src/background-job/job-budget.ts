import { DateTime, Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { spanOfOwnerWindow } from "../cost-limit/cost-limit-window.ts";
import { scheduledTaskCostSpentTodayUsd } from "../personal-agent/scheduled-task-budget.ts";
import { selfStartedBudgetToday } from "../personal-agent/self-started-budget.ts";
import type { JobOrigin } from "./background-job-values.ts";

const isScheduledTaskBudgetSpent = (behavior: BehaviorConfig) =>
  scheduledTaskCostSpentTodayUsd(behavior).pipe(
    Effect.map(
      (spentUsd) => spentUsd >= behavior.scheduledTaskDailyCostBudgetUsd
    )
  );

const isSelfStartedBudgetSpent = (behavior: BehaviorConfig) =>
  selfStartedBudgetToday(behavior).pipe(
    Effect.map(({ isReached }) => isReached)
  );

export const hasDailyBudget = (origin: JobOrigin) =>
  origin === "schedule" || origin === "goal_plan";

export const isBudgetSpent = (origin: JobOrigin, behavior: BehaviorConfig) => {
  switch (origin) {
    case "schedule": {
      return isScheduledTaskBudgetSpent(behavior);
    }
    case "goal_plan": {
      return isSelfStartedBudgetSpent(behavior);
    }
    case "owner_message":
    case "trigger": {
      return Effect.succeed(false);
    }
    default: {
      return origin satisfies never;
    }
  }
};

export const budgetResetOf = Effect.fnUntraced(function* budgetResetOf(
  origin: JobOrigin,
  behavior: BehaviorConfig
) {
  if (!(yield* isBudgetSpent(origin, behavior))) {
    return;
  }
  const { resetsAt } = yield* spanOfOwnerWindow("daily", behavior);
  return DateTime.formatIso(resetsAt);
});
