import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import type { JobUse } from "./job-allowances.ts";
import { alertPartsOf, quotedGoalOf } from "./job-goal-quote.ts";
import { jobTurnEventIdPrefixOf } from "./job-turn-event-id.ts";
import type { OwnerWait } from "./run-job-turn.ts";
import { isScheduledTaskBudgetSpent } from "./start-job.ts";

export const keepGoingQuestionText =
  "This is taking longer than I planned. Keep going?";

export const keepGoingQuestionOf = (
  job: Pick<BackgroundJob, "origin" | "startContext">,
  isAtBudget: boolean
) => {
  if (job.origin === "owner_message") {
    return keepGoingQuestionText;
  }
  const work = `My work on "${quotedGoalOf(job)}"`;
  return [
    ...alertPartsOf(job),
    isAtBudget
      ? `${work} stopped at the daily limit for Scheduled Tasks.`
      : `${work} is taking longer than I planned.`,
    "Keep going?",
  ].join(" ");
};

export type JobLimit = "cost" | "job_turns" | "time" | "scheduled_task_budget";

export type KeepGoing = "KeptGoing" | "NotAsked" | "NotRunning";

type AllowanceBehavior = Pick<
  BehaviorConfig,
  "jobCostCapUsd" | "jobMaxJobTurns" | "jobTimeLimitMillis"
>;

const jobCostUsd = Effect.fnUntraced(function* jobCostUsd(
  jobId: string,
  behavior: BehaviorConfig
) {
  const ledger = yield* UsageLedger;
  return yield* ledger.eventPrefixCostUsd(
    jobTurnEventIdPrefixOf(jobId),
    behavior
  );
});

export const reachedLimitOf = (
  allowanceFrom: JobUse,
  use: JobUse,
  behavior: AllowanceBehavior
): Option.Option<JobLimit> => {
  if (use.costUsd - allowanceFrom.costUsd >= behavior.jobCostCapUsd) {
    return Option.some("cost");
  }
  if (use.jobTurns - allowanceFrom.jobTurns >= behavior.jobMaxJobTurns) {
    return Option.some("job_turns");
  }
  if (
    use.workMillis - allowanceFrom.workMillis >=
    behavior.jobTimeLimitMillis
  ) {
    return Option.some("time");
  }
  return Option.none();
};

const useOf = Effect.fnUntraced(function* useOf(
  job: BackgroundJob,
  behavior: BehaviorConfig
) {
  return {
    costUsd: yield* jobCostUsd(job.jobId, behavior),
    jobTurns: job.stepsDone,
    workMillis: job.allowance.workMillis,
  } satisfies JobUse;
});

const isStoppedByBudget = (
  { origin, allowance }: BackgroundJob,
  behavior: BehaviorConfig
) =>
  origin === "schedule" && !allowance.keptGoing
    ? isScheduledTaskBudgetSpent(behavior)
    : Effect.succeed(false);

export const reachedJobLimit = Effect.fnUntraced(function* reachedJobLimit(
  job: BackgroundJob,
  behavior: BehaviorConfig
) {
  if (yield* isStoppedByBudget(job, behavior)) {
    return Option.some<JobLimit>("scheduled_task_budget");
  }
  return reachedLimitOf(
    job.allowance.from,
    yield* useOf(job, behavior),
    behavior
  );
});

export const keepGoingWaitOf = Effect.fnUntraced(function* keepGoingWaitOf(
  jobId: string
) {
  const job = yield* (yield* BackgroundJobs).byId(jobId);
  if (Option.isNone(job) || job.value.status !== "running") {
    return "Ended" satisfies OwnerWait;
  }
  return (
    job.value.allowance.asksToKeepGoing ? "Waits" : "Answered"
  ) satisfies OwnerWait;
});

const wakeToGoOn = (jobId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.wake(jobId)),
    Effect.catchTag("JobWorkflowFailed", (failure) =>
      Effect.logWarning(
        "The job was not woken after Keep going; its hourly check goes on",
        { jobId, cause: failure.cause }
      )
    )
  );

export const keepBackgroundJobGoing = Effect.fnUntraced(
  function* keepBackgroundJobGoing(jobId: string, behavior: BehaviorConfig) {
    const jobs = yield* BackgroundJobs;
    const job = yield* jobs.byId(jobId);
    if (Option.isNone(job) || job.value.status !== "running") {
      return "NotRunning" satisfies KeepGoing;
    }
    const costUsd = yield* jobCostUsd(jobId, behavior);
    if (!(yield* jobs.keepGoing(jobId, costUsd))) {
      return "NotAsked" satisfies KeepGoing;
    }
    yield* wakeToGoOn(jobId);
    return "KeptGoing" satisfies KeepGoing;
  }
);

export const pausedAtJobLimit = Effect.fnUntraced(function* pausedAtJobLimit(
  job: BackgroundJob,
  behavior: BehaviorConfig,
  onMessageWaits: () => void
) {
  if (job.allowance.asksToKeepGoing) {
    return true;
  }
  const reached = yield* reachedJobLimit(job, behavior);
  if (Option.isNone(reached)) {
    return false;
  }
  yield* Effect.logInfo("A Background Job reached a job limit", {
    jobId: job.jobId,
    limit: reached.value,
  });
  const question = keepGoingQuestionOf(
    job,
    reached.value === "scheduled_task_budget"
  );
  if (yield* (yield* BackgroundJobs).askToKeepGoing(job.jobId, question)) {
    onMessageWaits();
  }
  return true;
});
