export const reminderCheckResults = [
  "checking",
  "help",
  "done",
  "nothing",
  "cost_limit",
  "cost_budget",
  "failed",
] as const;

export type ReminderCheckResult = (typeof reminderCheckResults)[number];

export const maxReminderHelpCharacters = 200;
