import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { budgetResetAtStepOf } from "./job-budget-wait.ts";
import { isJobHeld } from "./job-own-work-wait.ts";

export type JobHold =
  | { readonly _tag: "Paused" }
  | { readonly _tag: "BudgetSpent"; readonly until: string };

export type JobHoldOf = (
  behavior: BehaviorConfig,
  jobId: string
) => Effect.Effect<Option.Option<JobHold>, unknown>;

export const jobHoldOf = Effect.fnUntraced(function* jobHoldOf(
  behavior: BehaviorConfig,
  jobId: string
) {
  if (yield* isJobHeld(jobId)) {
    return Option.some<JobHold>({ _tag: "Paused" });
  }
  const job = yield* (yield* BackgroundJobs).byId(jobId);
  const until = Option.isSome(job)
    ? yield* budgetResetAtStepOf(job.value, behavior)
    : undefined;
  return until === undefined
    ? Option.none<JobHold>()
    : Option.some<JobHold>({ _tag: "BudgetSpent", until });
});
