import { Effect, Option } from "effect";

import { partRunOf } from "../job-part/part-ids.ts";
import { failPart, openPartTurn } from "../job-part/part-turn.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { failBackgroundJob } from "./job-end.ts";
import { isJobHeld } from "./job-own-work-wait.ts";
import { waitsForPlace } from "./job-place-wait.ts";
import { isReplacedRunner } from "./job-runner.ts";
import type { JobRunner } from "./job-runner.ts";
import type { JobTurnOpening, JobTurnStart } from "./job-turn-target.ts";
import { openJobTurn } from "./job-turn.ts";
import { isResting } from "./job-wait.ts";

const rests = (jobId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.byId(jobId)),
    Effect.map(
      Option.exists((job) => job.status === "running" && isResting(job))
    )
  );

export const openTurnOfJob = Effect.fnUntraced(function* openTurnOfJob(
  runnerId: string | undefined,
  start: JobTurnStart
) {
  const partRun = partRunOf(start.jobId, runnerId);
  if (partRun !== undefined) {
    return yield* openPartTurn(partRun, start);
  }
  if (yield* isReplacedRunner({ jobId: start.jobId, runnerId })) {
    return { _tag: "Ended" } satisfies JobTurnOpening;
  }
  if (yield* rests(start.jobId)) {
    return { _tag: "JobWaits" } satisfies JobTurnOpening;
  }
  if (yield* isJobHeld(start.jobId)) {
    return { _tag: "OwnWorkPaused" } satisfies JobTurnOpening;
  }
  if (yield* waitsForPlace(start.jobId)) {
    return { _tag: "WaitsForPlace" } satisfies JobTurnOpening;
  }
  return yield* openJobTurn(start);
});

export const failJob = Effect.fnUntraced(function* failJob(runner: JobRunner) {
  const { jobId } = runner;
  const partRun = partRunOf(jobId, runner.runnerId);
  if (partRun !== undefined) {
    yield* failPart(partRun);
    return false;
  }
  if ((yield* isReplacedRunner(runner)) || (yield* rests(jobId))) {
    return false;
  }
  return yield* failBackgroundJob(jobId);
});
