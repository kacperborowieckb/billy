import { DateTime, Effect, Option } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { trustOfFire } from "../trigger/fire-data.ts";
import type { StoredFire } from "../trigger/triggers.ts";
import { Triggers } from "../trigger/triggers.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { isJobHeld } from "./job-own-work-wait.ts";
import { stopBackgroundJob } from "./job-stop.ts";
import { hasLiveSubject, jobsWithoutLiveGoalIn } from "./job-subject-state.ts";
import type { JobWaitingForBudget, WaitingJob } from "./job-waits.ts";

export const stopsWithoutSubject = Effect.fnUntraced(
  function* stopsWithoutSubject(
    job: Pick<BackgroundJob, "jobId" | "origin" | "startContext" | "subjectId">
  ) {
    const { database } = yield* AgentStorage;
    if (yield* hasLiveSubject(database, job)) {
      return false;
    }
    yield* stopBackgroundJob(job.jobId, crypto.randomUUID());
    return true;
  }
);

const endByFires = Effect.fnUntraced(function* endByFires(
  { jobId, wait: { triggerId } }: WaitingJob,
  fires: readonly StoredFire[]
) {
  const { database } = yield* AgentStorage;
  const jobs = yield* BackgroundJobs;
  const trigger =
    triggerId === undefined
      ? Option.none()
      : yield* (yield* Triggers).byId(triggerId);
  yield* database.transaction(() =>
    Effect.gen(function* endByFiresEffect() {
      if (Option.isSome(trigger)) {
        for (const fire of fires) {
          yield* jobs.raiseTrust(
            jobId,
            trustOfFire(trigger.value, fire),
            fire.recordIds
          );
        }
      }
      yield* jobs.waits.end(jobId, "fire");
    })
  );
});

const endWaitWhenDue = Effect.fnUntraced(function* endWaitWhenDue(
  job: WaitingJob
) {
  if ((yield* stopsWithoutSubject(job)) || (yield* isJobHeld(job.jobId))) {
    return;
  }
  const { waits } = yield* BackgroundJobs;
  const fires = yield* waits.firesOf(job.wait);
  if (fires.length > 0) {
    yield* endByFires(job, fires);
    return;
  }
  const now = yield* DateTime.now;
  if (DateTime.isLessThanOrEqualTo(DateTime.makeUnsafe(job.wait.until), now)) {
    yield* waits.end(
      job.jobId,
      job.wait.triggerId === undefined ? "date" : "latest_date"
    );
  }
});

const endBudgetWaitWhenDue = Effect.fnUntraced(function* endBudgetWaitWhenDue(
  job: JobWaitingForBudget
) {
  if ((yield* stopsWithoutSubject(job)) || (yield* isJobHeld(job.jobId))) {
    return;
  }
  const now = yield* DateTime.now;
  if (
    DateTime.isLessThanOrEqualTo(DateTime.makeUnsafe(job.budgetWaitUntil), now)
  ) {
    yield* (yield* BackgroundJobs).waits.endBudgetWait(job.jobId);
  }
});

export const stopJobsWithoutGoal = Effect.gen(
  function* stopJobsWithoutGoalEffect() {
    const { database } = yield* AgentStorage;
    yield* Effect.forEach(
      yield* jobsWithoutLiveGoalIn(database),
      ({ jobId }) => stopBackgroundJob(jobId, crypto.randomUUID()),
      { discard: true }
    );
  }
);

export const endDueWaits = Effect.gen(function* endDueWaitsEffect() {
  const { waits } = yield* BackgroundJobs;
  yield* Effect.forEach(yield* waits.waiting, endWaitWhenDue, {
    discard: true,
  });
  yield* Effect.forEach(yield* waits.waitingForBudget, endBudgetWaitWhenDue, {
    discard: true,
  });
});
