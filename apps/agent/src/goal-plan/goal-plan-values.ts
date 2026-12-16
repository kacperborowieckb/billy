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
  "noted",
] as const;

export type GoalPlanChange = (typeof goalPlanChanges)[number];

export const goalQuestionAnswers = ["done", "keep_going"] as const;

export const goalWebSearchAnswers = ["allowed", "refused"] as const;

export type GoalWebSearchAnswer = (typeof goalWebSearchAnswers)[number];

export const goalWebSearchRules = [
  "open",
  "ask_first",
  "asked",
  ...goalWebSearchAnswers,
] as const;

export type GoalWebSearchRule = (typeof goalWebSearchRules)[number];

export const goalResearchNotes = ["retry", "nothing_useful", "failed"] as const;

export type GoalResearchNote = (typeof goalResearchNotes)[number];

export const maxPlanTextCharacters = 200;
