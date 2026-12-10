export const triggerStates = ["proposed", "active"] as const;

export type TriggerState = (typeof triggerStates)[number];

export const triggerDays = 30;

export const maxTriggerLabelCharacters = 40;

export const maxTriggerWhenCharacters = 120;

export const maxFireKeyCharacters = 200;

export const triggerToolName = "triggers";
