export const quietLookSlots = ["first", "second", "third"] as const;

export type QuietLookSlot = (typeof quietLookSlots)[number];

export const quietLookResults = [
  "nothing_new",
  "silent",
  "help",
  "job_started",
  "cost_budget",
  "cost_limit",
  "stopped",
  "interrupted",
  "failed",
] as const;

export type QuietLookResult = (typeof quietLookResults)[number];

export const goalHelpKinds = [
  "result",
  "question",
  "web_search",
  "plan_paused",
  "watch",
] as const;

export type GoalHelpKind = (typeof goalHelpKinds)[number];

export const goalHelpAnswers = ["shown", "yes", "not_now", "no"] as const;

export type GoalHelpAnswer = (typeof goalHelpAnswers)[number];

export const goalHelpOutcomes = ["answered", "ignored", "passed"] as const;

export type GoalHelpOutcome = (typeof goalHelpOutcomes)[number];

export const ignoredMessagesBeforeQuiet = 2;

export const daysBetweenLooksAtAnUnchangedGoal = 7;

export const daysBetweenLooksAtARepeatingEvent = 30;

export const quietDaysAfterIgnored = 7;

export const daysHelpWaitsForBrief = 7;

export const daysBetweenWatchSuggestions = 7;

export const daysOfCalendarAhead = 7;

export const maxHelpTextCharacters = 200;

export const maxHelpResultCharacters = 3000;
