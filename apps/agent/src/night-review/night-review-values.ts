export const nightReviewSteps = [
  "memory",
  "outcomes",
  "goal_help",
  "habits",
  "goals",
] as const;

export type NightReviewStepName = (typeof nightReviewSteps)[number];

export const nightReviewChangeKinds = [
  "save",
  "replace",
  "close",
  "habit",
] as const;

export type NightReviewChangeKind = (typeof nightReviewChangeKinds)[number];

export const nightReviewResults = [
  "failed",
  "stopped",
  "cost_limit",
  "cost_budget",
  "changed",
  "no_change",
  "no_input",
] as const;

export type NightReviewResult = (typeof nightReviewResults)[number];

export const maxFailedNights = 3;
