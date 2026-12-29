import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { Schedules } from "../schedule/schedules.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import {
  showWithdrawnCards,
  withdrawOpenCardsOf,
} from "./job-cards-withdraw.ts";
import { isBeyondStop } from "./job-forms.ts";
import { giveFreePlaces } from "./job-place-wait.ts";
import { jobTurnEventIdOf } from "./job-turn-event-id.ts";

export type JobStop = "Stopped" | "StoppedAfterSendStarted" | "NotRunning";

export type StopJobForOwner = (
  behavior: BehaviorConfig,
  jobId: string,
  eventId: string
) => Effect.Effect<JobStop, unknown>;

const stopInStore = (jobId: string, eventId: string) =>
  Effect.gen(function* stopInStoreEffect() {
    const { database } = yield* AgentStorage;
    const jobs = yield* BackgroundJobs;
    return yield* database.transaction(() =>
      Effect.gen(function* stopInTransaction() {
        const hasSendStarted = (yield* jobs.forms.ofJob(jobId)).some(
          isBeyondStop
        );
        const stopped = yield* jobs.markStopped(jobId);
        if (Option.isNone(stopped)) {
          return Option.none();
        }
        yield* jobs.steering.deleteOfJob(jobId);
        yield* (yield* TurnProgress).forgetSettled([
          jobTurnEventIdOf(jobId, stopped.value.stepsDone + 1),
        ]);
        const withdrawn = yield* withdrawOpenCardsOf(eventId, [stopped.value]);
        return Option.some({
          runnerId: stopped.value.runnerId,
          withdrawn,
          hasSendStarted,
        });
      })
    );
  });

const wakeToEnd = (runnerId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.wakeInstance(runnerId)),
    Effect.catchTag("JobWorkflowFailed", (failure) =>
      Effect.logWarning(
        "The stopped job was not woken; its instance is deleted later",
        { runnerId, cause: failure.cause }
      )
    )
  );

const afterStop = <Services>(
  jobId: string,
  step: Effect.Effect<unknown, unknown, Services>
) =>
  step.pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("A step after the stop of a job failed", {
        jobId,
        cause,
      })
    )
  );

export const stopBackgroundJob = Effect.fnUntraced(function* stopBackgroundJob(
  jobId: string,
  eventId: string
) {
  const stopped = yield* stopInStore(jobId, eventId);
  if (Option.isNone(stopped)) {
    return "NotRunning" satisfies JobStop;
  }
  const { runnerId, withdrawn, hasSendStarted } = stopped.value;
  yield* afterStop(jobId, showWithdrawnCards(withdrawn));
  if (runnerId !== undefined) {
    yield* wakeToEnd(runnerId);
  }
  yield* (yield* Schedules).rearmWithoutFailing;
  return (
    hasSendStarted ? "StoppedAfterSendStarted" : "Stopped"
  ) satisfies JobStop;
});

export const stopJobForOwner = Effect.fnUntraced(function* stopJobForOwner(
  behavior: BehaviorConfig,
  jobId: string,
  eventId: string
) {
  const stop = yield* stopBackgroundJob(jobId, eventId);
  if (stop !== "NotRunning") {
    yield* afterStop(jobId, giveFreePlaces(behavior));
  }
  return stop;
});

export const stopEveryBackgroundJob = Effect.fnUntraced(
  function* stopEveryBackgroundJob() {
    const running = yield* (yield* BackgroundJobs).running;
    yield* Effect.forEach(
      running,
      ({ jobId }) => stopBackgroundJob(jobId, crypto.randomUUID()),
      { discard: true }
    );
  }
);
