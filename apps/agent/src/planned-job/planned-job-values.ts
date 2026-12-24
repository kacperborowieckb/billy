import { maxEntryTextCharacters } from "../work-log/work-log-values.ts";

export const plannedJobStates = [
  "open",
  "started",
  "missed",
  "replaced",
  "stopped",
  "closed",
] as const;

export type PlannedJobState = (typeof plannedJobStates)[number];

export type PlannedJobEnd = Exclude<PlannedJobState, "open">;

export const maxPlannedTextCharacters = maxEntryTextCharacters;

export const plannedJobsToolName = "planned_jobs";
