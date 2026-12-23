import { Effect, Option } from "effect";

import { failGoalJob } from "../goal-job/goal-job-end.ts";
import { openGoalJobTurn } from "../goal-job/goal-job-turn.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { failBackgroundJob } from "./job-end.ts";
import { isJobHeld } from "./job-own-work-wait.ts";
import { waitsForPlace } from "./job-place-wait.ts";
import type { JobTurnOpening, JobTurnStart } from "./job-turn-target.ts";
import { openJobTurn } from "./job-turn.ts";

const goalJobOf = (jobId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.byId(jobId)),
    Effect.map(Option.filter(({ origin }) => origin === "goal_plan"))
  );

export const openTurnOfJob = Effect.fnUntraced(function* openTurnOfJob(
  start: JobTurnStart
) {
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

export const failJob = Effect.fnUntraced(function* failJob(jobId: string) {
  return Option.isNone(yield* goalJobOf(jobId))
    ? yield* failBackgroundJob(jobId)
    : yield* failGoalJob(jobId);
});
