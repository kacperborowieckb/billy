import { eq } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import { runOpenForgetSteps } from "../forget/forget-steps.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { forgetRuns } from "../personal-agent/forget-schema.ts";
import { Schedules } from "../schedule/schedules.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import {
  showWithdrawnCards,
  withdrawOpenCardsOf,
} from "./job-cards-withdraw.ts";
import { backgroundJobsStepName } from "./job-forget-step.ts";
import { JobsNotDeleted } from "./jobs-not-deleted.ts";

export const forgetEveryBackgroundJob = Effect.gen(
  function* forgetEveryBackgroundJobEffect() {
    const { database } = yield* AgentStorage;
    const jobs = yield* BackgroundJobs;
    const forgetId = crypto.randomUUID();
    const forgotten = yield* database.transaction(() =>
      jobs.markForgotten(forgetId).pipe(
        Effect.tap((marked) =>
          marked.length === 0
            ? Effect.void
            : DateTime.now.pipe(
                Effect.flatMap((now) =>
                  database.insert(forgetRuns).values({
                    forgetId,
                    step: backgroundJobsStepName,
                    recordedAt: DateTime.formatIso(now),
                  })
                )
              )
        ),
        Effect.flatMap((marked) =>
          withdrawOpenCardsOf(forgetId, marked).pipe(
            Effect.map((withdrawn) => ({
              jobIds: marked.map(({ jobId }) => jobId),
              withdrawn,
            }))
          )
        )
      )
    );
    yield* showWithdrawnCards(forgotten.withdrawn);
    if (forgotten.jobIds.length > 0) {
      yield* runOpenForgetSteps();
      yield* (yield* Schedules).rearmWithoutFailing;
    }
    return forgotten.jobIds;
  }
);

export const deleteEveryBackgroundJob = Effect.gen(
  function* deleteEveryBackgroundJobEffect() {
    const { database } = yield* AgentStorage;
    yield* forgetEveryBackgroundJob;
    yield* runOpenForgetSteps();
    const stillOpen = yield* database
      .select({ forgetId: forgetRuns.forgetId })
      .from(forgetRuns)
      .where(eq(forgetRuns.step, backgroundJobsStepName));
    if (stillOpen.length > 0) {
      return yield* new JobsNotDeleted({ openSteps: stillOpen.length });
    }
  }
);
