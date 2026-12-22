import { and, asc, eq } from "drizzle-orm";
import { Context, DateTime, Duration, Effect, Layer, Option } from "effect";

import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { backgroundJobsStep } from "../background-job/job-forget-step.ts";
import { BrowserTaskQueue } from "../browser-task/browser-task-queue.ts";
import { ownerComputerStep } from "../browser/owner-computer-forget-step.ts";
import { FileObjects } from "../file/file-objects.ts";
import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { forgetRuns } from "../personal-agent/forget-schema.ts";
import { fileObjectsStep } from "./file-objects-step.ts";
import type { ForgetScope } from "./forget-plan.ts";

export interface ForgetStep {
  readonly name: string;
  readonly isNeededFor?: (scope: ForgetScope) => boolean;
  readonly run: (forgetId: string) => Effect.Effect<void, unknown>;
}

export const forgetStepRetryMinutes = 5;

const retryInterval = { minutes: forgetStepRetryMinutes } as const;

export class ForgetSteps extends Context.Service<
  ForgetSteps,
  { readonly steps: readonly ForgetStep[] }
>()("ForgetSteps") {
  static readonly layer = (
    destroyComputer: () => Promise<void>,
    extraStepsOf: () => readonly ForgetStep[]
  ) =>
    Layer.effect(
      ForgetSteps,
      Effect.gen(function* makeForgetSteps() {
        const { database } = yield* AgentStorage;
        const fileStep = fileObjectsStep(database, yield* FileObjects);
        const jobsStep = backgroundJobsStep(yield* BackgroundJobs);
        const computerStep = ownerComputerStep(
          yield* BrowserTaskQueue,
          destroyComputer
        );
        return {
          get steps() {
            return [fileStep, jobsStep, computerStep, ...extraStepsOf()];
          },
        };
      })
    );
}

type Database = AgentStorage["Service"]["database"];

const openRunsIn = (database: Database) =>
  database.select().from(forgetRuns).orderBy(asc(forgetRuns.recordedAt));

export const forgetStepsAlarmAt = Effect.fnUntraced(
  function* forgetStepsAlarmAt(database: Database) {
    const [oldest] = yield* openRunsIn(database);
    const recorded = Option.fromNullishOr(oldest).pipe(
      Option.flatMap(({ recordedAt }) => DateTime.make(recordedAt))
    );
    if (Option.isNone(recorded)) {
      return Option.none<DateTime.Utc>();
    }
    const now = yield* DateTime.now;
    const retryMillis =
      DateTime.toEpochMillis(DateTime.add(recorded.value, retryInterval)) -
      DateTime.toEpochMillis(recorded.value);
    const elapsed =
      DateTime.toEpochMillis(now) - DateTime.toEpochMillis(recorded.value);
    const attempts = Math.floor(elapsed / retryMillis) + 1;
    return Option.some(
      DateTime.addDuration(
        recorded.value,
        Duration.millis(attempts * retryMillis)
      )
    );
  }
);

export const openStepNamesOf = Effect.fnUntraced(function* openStepNamesOf(
  forgetId: string
) {
  const { database } = yield* AgentStorage;
  const runs = yield* database
    .select({ step: forgetRuns.step })
    .from(forgetRuns)
    .where(eq(forgetRuns.forgetId, forgetId));
  return runs.map(({ step }) => step);
});

export const runOpenForgetSteps = Effect.fnUntraced(
  function* runOpenForgetSteps() {
    const { database } = yield* AgentStorage;
    const journal = yield* Journal;
    const { steps } = yield* ForgetSteps;
    for (const { forgetId, step } of yield* openRunsIn(database)) {
      const known = steps.find(({ name }) => name === step);
      if (known === undefined) {
        yield* Effect.logWarning("A Forget step has no code", { step });
        continue;
      }
      const done = yield* known.run(forgetId).pipe(
        Effect.as(true),
        Effect.catchCause((cause) =>
          Effect.logWarning("A Forget step failed and will run again", {
            step,
            cause,
          }).pipe(Effect.as(false))
        )
      );
      if (done) {
        yield* database.transaction(() =>
          Effect.gen(function* closeStep() {
            const closed = yield* database
              .delete(forgetRuns)
              .where(
                and(
                  eq(forgetRuns.forgetId, forgetId),
                  eq(forgetRuns.step, step)
                )
              )
              .returning();
            if (closed.length > 0) {
              yield* journal.append({
                _tag: "ForgetStepDone",
                eventId: forgetId,
                forgetId,
                step,
              });
            }
          })
        );
      }
    }
  }
);

export const runOpenForgetStepsAtAlarm = runOpenForgetSteps().pipe(
  Effect.catchCause((cause) =>
    Effect.logError("The open Forget steps did not run", cause)
  )
);
