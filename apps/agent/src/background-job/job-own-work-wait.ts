import { Effect, Option } from "effect";

import { isRunHeld } from "../own-work/own-work-state.ts";
import { starterOfJob } from "../own-work/run-starter.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { OwnerWait } from "./run-job-turn.ts";

export const isJobHeld = Effect.fnUntraced(function* isJobHeld(jobId: string) {
  const job = yield* (yield* BackgroundJobs).byId(jobId);
  return (
    Option.isSome(job) &&
    job.value.status === "running" &&
    (yield* isRunHeld(starterOfJob[job.value.origin]))
  );
});

export const ownWorkWaitOf = Effect.fnUntraced(function* ownWorkWaitOf(
  jobId: string
) {
  if (!(yield* (yield* BackgroundJobs).isRunning(jobId))) {
    return "Ended" satisfies OwnerWait;
  }
  return ((yield* isJobHeld(jobId)) ? "Waits" : "Answered") satisfies OwnerWait;
});
