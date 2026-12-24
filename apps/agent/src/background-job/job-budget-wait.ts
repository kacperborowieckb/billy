import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { budgetResetOf } from "./job-budget.ts";

export const budgetResetAtStepOf = (
  { allowance, origin }: Pick<BackgroundJob, "allowance" | "origin">,
  behavior: BehaviorConfig
) =>
  allowance.asksToKeepGoing
    ? Effect.succeed(undefined)
    : budgetResetOf(origin, behavior);

export const waitsForBudget = Effect.fnUntraced(function* waitsForBudget(
  job: BackgroundJob,
  behavior: BehaviorConfig
) {
  const until = yield* budgetResetAtStepOf(job, behavior);
  if (until === undefined) {
    return false;
  }
  yield* (yield* BackgroundJobs).waits.waitForBudget(job.jobId, until);
  yield* Effect.logInfo("A Background Job waits for its daily Budget", {
    jobId: job.jobId,
    until,
  });
  return true;
});
