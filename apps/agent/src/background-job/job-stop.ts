import { Effect, Option } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { Schedules } from "../schedule/schedules.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import {
  showWithdrawnCards,
  withdrawOpenCardsOf,
} from "./job-cards-withdraw.ts";
import { jobTurnEventIdOf } from "./job-turn-event-id.ts";

export type JobStop = "Stopped" | "NotRunning";

const stopInStore = (jobId: string, eventId: string) =>
  Effect.gen(function* stopInStoreEffect() {
    const { database } = yield* AgentStorage;
    const jobs = yield* BackgroundJobs;
    return yield* database.transaction(() =>
      Effect.gen(function* stopInTransaction() {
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

export const stopBackgroundJob = Effect.fnUntraced(function* stopBackgroundJob(
  jobId: string,
  eventId: string
) {
  const stopped = yield* stopInStore(jobId, eventId);
  if (Option.isNone(stopped)) {
    return "NotRunning" satisfies JobStop;
  }
  const { runnerId, withdrawn } = stopped.value;
  yield* showWithdrawnCards(withdrawn);
  if (runnerId !== undefined) {
    yield* wakeToEnd(runnerId);
  }
  yield* (yield* Schedules).rearmWithoutFailing;
  return "Stopped" satisfies JobStop;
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
