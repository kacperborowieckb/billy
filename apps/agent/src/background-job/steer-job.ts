import { Effect, Option } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { showWithdrawnCards } from "./job-cards-withdraw.ts";
import type { JobSteering, JobSteeringOutcome } from "./job-steering.ts";
import { jobTurnEventIdsUpTo } from "./job-turn-event-id.ts";
import { withdrawFormCardsOf } from "./withdraw-form-cards.ts";

export interface OwnerSteering {
  readonly turnEventId: string;
  readonly words: readonly [JobSteering, ...JobSteering[]];
}

export type SteerJob = (
  jobId: string,
  steering: OwnerSteering
) => Effect.Effect<JobSteeringOutcome, unknown>;

const steerInStore = Effect.fnUntraced(function* steerInStore(
  jobId: string,
  { turnEventId, words }: OwnerSteering
) {
  const jobs = yield* BackgroundJobs;
  const outcome: JobSteeringOutcome = yield* jobs.steering.steer(jobId, words);
  const job = yield* jobs.byId(jobId);
  const withdrawn =
    outcome === "Steered" && Option.isSome(job)
      ? yield* withdrawFormCardsOf(turnEventId, {
          jobId,
          turnEventIds: jobTurnEventIdsUpTo(jobId, job.value.stepsDone),
        })
      : [];
  return { outcome, withdrawn };
});

const wakeJobWithForms = Effect.fnUntraced(function* wakeJobWithForms(
  jobId: string
) {
  const jobs = yield* BackgroundJobs;
  if ((yield* jobs.forms.ofJob(jobId)).length > 0) {
    yield* jobs.wake(jobId);
  }
});

const afterSteering = <Services>(
  jobId: string,
  step: Effect.Effect<unknown, unknown, Services>
) =>
  step.pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("A step after the words of the Owner to a job failed", {
        jobId,
        cause,
      })
    )
  );

export const steerJobForOwner = Effect.fnUntraced(function* steerJobForOwner(
  jobId: string,
  steering: OwnerSteering
) {
  const { database } = yield* AgentStorage;
  const { outcome, withdrawn } = yield* database.transaction(() =>
    steerInStore(jobId, steering)
  );
  yield* afterSteering(jobId, showWithdrawnCards(withdrawn));
  yield* afterSteering(jobId, wakeJobWithForms(jobId));
  return outcome;
});
