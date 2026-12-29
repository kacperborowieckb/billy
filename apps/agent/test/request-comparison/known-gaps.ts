import type { KnownGap, TaskOutsideBilly } from "./request-comparison.ts";

export const knownGaps: readonly KnownGap[] = [];

export const tasksOutsideBilly: readonly TaskOutsideBilly[] = [
  {
    task: "eval_judge",
    reason: "only the Eval runner calls it, and no Owner has a Trace of it",
  },
];
