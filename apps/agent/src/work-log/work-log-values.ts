import { defaultBehaviorConfig } from "../behavior/behavior-config.ts";
import { maxFireKeyCharacters } from "../trigger/trigger-values.ts";

export const maxEntryTextCharacters =
  defaultBehaviorConfig.followUpFocusMaxCharacters;

export const maxFindingKeyCharacters = maxFireKeyCharacters;

export const workLogSubjectKinds = [
  "goal_plan",
  "schedule",
  "trigger",
] as const;

export interface WorkLogSubject {
  readonly kind: (typeof workLogSubjectKinds)[number];
  readonly id: string;
}

export const workLogEntryKinds = ["done", "found", "failed", "next"] as const;

export type WorkLogEntryKind = (typeof workLogEntryKinds)[number];

export const runOutcomes = [
  "unfinished",
  "earlier_job_still_ran",
  "message_sent",
  "nothing_to_say",
  "job_finished",
  "stopped",
  "failed",
] as const;

export type RunOutcome = (typeof runOutcomes)[number];

export type RunEnding = Exclude<
  RunOutcome,
  "unfinished" | "earlier_job_still_ran"
>;

export const kindOfEnding = {
  message_sent: "done",
  nothing_to_say: "done",
  job_finished: "done",
  stopped: "failed",
  failed: "failed",
} as const satisfies Record<RunEnding, WorkLogEntryKind>;

export const runOutcomeText = {
  unfinished: "the run has not ended",
  earlier_job_still_ran: "the job of an earlier run still ran",
  message_sent: "the run sent a message",
  nothing_to_say: "the run had nothing to say",
  job_finished: "the job finished",
  stopped: "the Owner stopped the job",
  failed: "the run failed",
} as const satisfies Record<RunOutcome, string>;

export const logWorkToolName = "log_work";

export const workLogToolName = "work_log";

export const readWorkLogToolName = "read_work_log";
