export const labOutcomes = [
  "replied",
  "reacted",
  "silent",
  "done",
  "held",
  "skipped",
  "superseded",
  "failed",
  "unfinished",
] as const;

export type LabOutcome = (typeof labOutcomes)[number];

export const partMarks = [
  "missing",
  "changed",
  "removed_by_forget",
  "redacted",
  "not_kept",
  "copy_not_checked",
  "thinking_left_out",
] as const;

export type PartMark = (typeof partMarks)[number];

export const stepMarks = ["step_text_not_kept", "request_not_exact"] as const;

export type StepMark = (typeof stepMarks)[number];

export const messageSections = [
  "owner_context",
  "conversation_rows",
  "tail",
  "all_messages",
] as const;

export type MessageSection = (typeof messageSections)[number];

export const gateDecisions = [
  "ran",
  "waits_for_owner",
  "refused",
  "not_reached",
] as const;

export type LabGateDecision = (typeof gateDecisions)[number];

export const ownerResults = ["sent", "not_sent", "nothing"] as const;

export type OwnerResult = (typeof ownerResults)[number];

export const labRunsLimit = 50;
