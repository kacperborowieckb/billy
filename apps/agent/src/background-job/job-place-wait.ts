import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { OwnerWait } from "./run-job-turn.ts";

const runningJob = (jobId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.byId(jobId)),
    Effect.map(Option.filter(({ status }) => status === "running"))
  );

export const waitsForPlace = (jobId: string) =>
  runningJob(jobId).pipe(Effect.map(Option.exists((job) => job.waitsForPlace)));

export const placeWaitOf = (jobId: string) =>
  runningJob(jobId).pipe(
    Effect.map(
      Option.match({
        onNone: (): OwnerWait => "Ended",
        onSome: (job): OwnerWait => (job.waitsForPlace ? "Waits" : "Answered"),
      })
    )
  );

export const giveFreePlaces = Effect.fnUntraced(function* giveFreePlaces(
  behavior: BehaviorConfig
) {
  const jobs = yield* BackgroundJobs;
  for (const jobId of yield* jobs.giveFreePlaces(
    behavior.maxRunningOwnBackgroundJobs
  )) {
    yield* jobs
      .wake(jobId)
      .pipe(
        Effect.catchTag("JobWorkflowFailed", ({ cause }) =>
          Effect.logWarning(
            "A job that got a place was not woken; it looks again within an hour",
            { jobId, cause }
          )
        )
      );
  }
});
