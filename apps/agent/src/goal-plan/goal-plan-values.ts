export const goalPlanStates = ["active", "paused", "ended"] as const;

export type GoalPlanState = (typeof goalPlanStates)[number];

export const goalPlanEndReasons = ["reached", "stopped"] as const;

export type GoalPlanEndReason = (typeof goalPlanEndReasons)[number];

export const goalPlanChanges = [
  "changed",
  "paused",
  "continued",
  "reached",
  "stopped",
  "put_back",
] as const;

export type GoalPlanChange = (typeof goalPlanChanges)[number];

export const goalQuestionAnswers = ["done", "keep_going"] as const;

export const maxPlanTextCharacters = 200;
