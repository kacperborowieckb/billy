import type { KnownGap, TaskOutsideBilly } from "./request-comparison.ts";

const noTextBetweenSteps = "no Trace keeps the text between the steps";

const noRequestKept = "its Trace keeps no request, or it has no Trace";

const kindsWithLaterSteps = [
  "reply",
  "scheduled_task",
  "proactive",
  "trigger",
  "job_turn",
  "job_part",
  "quiet_look",
];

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
  ...["job_turn", "job_part"].map((kind) => ({
    kind,
    step: "first" as const,
    reason: "its Trace keeps the names of the tools and not their definitions",
  })),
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
  ...kindsWithLaterSteps.map((kind) => ({
    kind,
    step: "later" as const,
    reason: noTextBetweenSteps,
  })),
];

export const tasksOutsideBilly: readonly TaskOutsideBilly[] = [
  {
    task: "eval_judge",
    reason: "only the Eval runner calls it, and no Owner has a Trace of it",
  },
];
