export const coachingSignalStates = [
  "new",
  "sent",
  "applied",
  "rejected",
  "ignored",
] as const;

export type CoachingSignalState = (typeof coachingSignalStates)[number];
