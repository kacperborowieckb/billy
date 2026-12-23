import { Effect, Option } from "effect";

import { failGoalJob } from "../goal-job/goal-job-end.ts";
import { openGoalJobTurn } from "../goal-job/goal-job-turn.ts";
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
import { isOpenWait } from "./job-wait.ts";

const isInWait = (jobId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.byId(jobId)),
    Effect.map(
      Option.exists(
        ({ status, wait }) => status === "running" && isOpenWait(wait)
      )
    )
  );

const goalJobOf = (jobId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.byId(jobId)),
    Effect.map(Option.filter(({ origin }) => origin === "goal_plan"))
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
  if (yield* isInWait(start.jobId)) {
    return { _tag: "JobWaits" } satisfies JobTurnOpening;
  }
  if (yield* isJobHeld(start.jobId)) {
    return { _tag: "OwnWorkPaused" } satisfies JobTurnOpening;
  }
  if (yield* waitsForPlace(start.jobId)) {
    return { _tag: "WaitsForPlace" } satisfies JobTurnOpening;
  }
  const goalJob = yield* goalJobOf(start.jobId);
  if (Option.isNone(goalJob)) {
    return yield* openJobTurn(start);
  }
  if (goalJob.value.status !== "running") {
    start.onMessageWaits();
    return { _tag: "Ended" } satisfies JobTurnOpening;
  }
  return yield* openGoalJobTurn({ ...start, job: goalJob.value });
});

export const failJob = Effect.fnUntraced(function* failJob(runner: JobRunner) {
  const { jobId } = runner;
  const partRun = partRunOf(jobId, runner.runnerId);
  if (partRun !== undefined) {
    yield* failPart(partRun);
    return false;
  }
  if ((yield* isReplacedRunner(runner)) || (yield* isInWait(jobId))) {
    return false;
  }
  return Option.isNone(yield* goalJobOf(jobId))
    ? yield* failBackgroundJob(jobId)
    : yield* failGoalJob(jobId);
});
