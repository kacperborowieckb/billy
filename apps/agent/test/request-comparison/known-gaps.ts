import type { KnownGap, TaskOutsideBilly } from "./request-comparison.ts";

const noRequestKept = "its Trace keeps no request, or it has no Trace";

const kindsWithNoRequest = [
  "browser_task",
  "compaction",
  "auto_review",
  "style_writer",
  "memory_review",
  "outcome_review",
  "goal_planning",
  "reminder_check",
  "quiet_look",
  "page_look",
];

export const knownGaps: readonly KnownGap[] = [
  ...kindsWithNoRequest.map((kind) => ({
    kind,
    step: "first" as const,
    reason: noRequestKept,
  })),
  {
    kind: "file_extract",
    step: "first",
    reason:
      "the call that reads a document runs outside the Model Gateway and has no Trace",
  },
  { kind: "quiet_look", step: "later", reason: noRequestKept },
];

export const tasksOutsideBilly: readonly TaskOutsideBilly[] = [
  {
    task: "eval_judge",
    reason: "only the Eval runner calls it, and no Owner has a Trace of it",
  },
];
