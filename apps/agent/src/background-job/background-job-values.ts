export const jobOrigins = ["owner_message", "goal_plan"] as const;

export type JobOrigin = (typeof jobOrigins)[number];

export const jobStatuses = [
  "running",
  "done",
  "failed",
  "stopped",
  "forgotten",
] as const;

export type JobStatus = (typeof jobStatuses)[number];

export const jobMessageKinds = [
  "result",
  "failure",
  "cards",
  "keep_going",
  "receipt",
] as const;

export type JobMessageKind = (typeof jobMessageKinds)[number];

export const jobMessageStates = ["waiting", "sending"] as const;

export type JobMessageState = (typeof jobMessageStates)[number];
