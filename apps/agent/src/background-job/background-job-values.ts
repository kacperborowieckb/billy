export const jobOrigins = [
  "owner_message",
  "schedule",
  "trigger",
  "goal_plan",
] as const;

export type JobOrigin = (typeof jobOrigins)[number];

export const originsOfOwnJobs = [
  "schedule",
  "trigger",
  "goal_plan",
] as const satisfies readonly JobOrigin[];

export type OriginOfOwnJob = (typeof originsOfOwnJobs)[number];

export const isOriginOfOwnJob = (origin: JobOrigin): origin is OriginOfOwnJob =>
  originsOfOwnJobs.some((ownOrigin) => ownOrigin === origin);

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
  "pictures",
  "form",
] as const;

export type JobMessageKind = (typeof jobMessageKinds)[number];

export const jobMessageStates = ["waiting", "sending"] as const;

export type JobMessageState = (typeof jobMessageStates)[number];
