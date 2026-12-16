import { Cause, Clock, Data, Effect, Option } from "effect";

import { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { ModelTask } from "../model-gateway/model-provider.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { burstWaitOf } from "../personal-agent/burst-wait.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import { reachedCostLimit } from "../personal-agent/owner-cost-limit-gate.ts";
import { unlessBurstBecomesDue } from "../personal-agent/owner-goes-first.ts";
import { selfStartedBudgetToday } from "../personal-agent/self-started-budget.ts";
import { NightReviewStore } from "./night-review-store.ts";
import type { StepState } from "./night-review-store.ts";
import type { NightReviewStepName } from "./night-review-values.ts";
import type { NightReviewRun, ReviewBatch, ReviewStep } from "./review-step.ts";
import { StepEndedEarly } from "./step-ended-early.ts";
import { changeCountOf, outcomeWithoutChanges } from "./step-outcome.ts";
import type { StepOutcome } from "./step-outcome.ts";

class AnswerCutOff extends Data.TaggedError("AnswerCutOff")<
  Record<never, never>
> {}

const answerOf = Effect.fnUntraced(function* answerOf(
  { behavior, event }: NightReviewRun,
  task: ModelTask,
  { system, request }: { readonly system: string; readonly request: string }
) {
  const inbox = yield* Inbox;
  const burstIsDue = inbox.burstIsDue(burstWaitOf(behavior));
  if ((yield* reachedCostLimit(behavior)) !== undefined) {
    return yield* new StepEndedEarly({ result: "cost_limit" });
  }
  if ((yield* selfStartedBudgetToday(behavior)).isReached) {
    return yield* new StepEndedEarly({ result: "cost_budget" });
  }
  if (yield* burstIsDue) {
    return yield* new StepEndedEarly({ result: "stopped" });
  }
  const gateway = yield* ModelGateway;
  const startedAt = yield* Clock.currentTimeMillis;
  const reply = yield* unlessBurstBecomesDue(
    behavior,
    "Night Review",
    gateway.generate({
      task,
      eventId: event.eventId,
      system,
      messages: [{ role: "user", content: request }],
      stepLimit: 1,
      deadlineAtMillis: startedAt + behavior.turnTimeLimitMillis,
    })
  );
  if (Option.isSome(reply) && reply.value.reachedOutputLimit) {
    return yield* new AnswerCutOff();
  }
  if (Option.isNone(reply) || (yield* burstIsDue)) {
    return yield* new StepEndedEarly({ result: "stopped" });
  }
  return reply.value.text;
});

const reviewBatch = Effect.fnUntraced(function* reviewBatch<E, R>(
  run: NightReviewRun,
  step: Pick<ReviewStep<never, never, never, never>, "name" | "task">,
  batch: ReviewBatch<E, R>
) {
  const { database } = yield* AgentStorage;
  const store = yield* NightReviewStore;
  const runEventId = run.event.eventId;
  const answers = yield* Effect.forEach(batch.requests, (request) =>
    answerOf(run, step.task, { system: batch.system, request })
  ).pipe(
    Effect.catchTag("StepEndedEarly", ({ result }) => Effect.succeed(result))
  );
  if (typeof answers === "string") {
    const outcome = outcomeWithoutChanges(answers, batch.inputs);
    yield* store.recordOutcome({ step: step.name, runEventId, outcome });
    return outcome;
  }
  return yield* database.transaction(() =>
    Effect.gen(function* applyAnswerEffect() {
      const { cursor = batch.end, ...applied } = yield* batch.apply(answers);
      const counted = { ...applied, inputs: batch.inputs };
      const outcome: StepOutcome = {
        ...counted,
        result:
          changeCountOf({ ...counted, result: "changed" }) > 0
            ? "changed"
            : "no_change",
      };
      yield* store.recordPassed({
        step: step.name,
        runEventId,
        outcome,
        cursor,
      });
      return outcome;
    })
  );
});

const failureNameOf = (cause: Cause.Cause<unknown>) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => "unexpected",
    onSome: (error) =>
      typeof error === "object" && error !== null && "_tag" in error
        ? error._tag
        : "unknown",
  });

const orWhenFailed =
  <FailureError, FailureServices>(
    step: NightReviewStepName,
    outcomeOfFailure: Effect.Effect<StepOutcome, FailureError, FailureServices>
  ) =>
  <E, R>(work: Effect.Effect<StepOutcome, E, R>) =>
    work.pipe(
      Effect.catchCause(
        (
          cause
        ): Effect.Effect<StepOutcome, E | FailureError, FailureServices> =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause)
            : Effect.logWarning("A step of the Night Review failed", {
                step,
                failure: failureNameOf(cause),
              }).pipe(Effect.andThen(outcomeOfFailure))
      )
    );

const nextBatchOf = Effect.fnUntraced(function* nextBatchOf<
  ReadError,
  ReadServices,
  ApplyError,
  ApplyServices,
>(
  run: NightReviewRun,
  step: ReviewStep<ReadError, ReadServices, ApplyError, ApplyServices>,
  { cursor, failedInputEnd }: Pick<StepState, "cursor" | "failedInputEnd">
) {
  const batch = yield* step.nextBatch(run, {
    cursor,
    through: failedInputEnd,
  });
  if (Option.isSome(batch) || failedInputEnd === undefined) {
    return batch;
  }
  const store = yield* NightReviewStore;
  yield* store.clearFailedInput(step.name);
  return yield* step.nextBatch(run, { cursor, through: undefined });
});

export const runReviewStep = Effect.fnUntraced(function* runReviewStep<
  ReadError,
  ReadServices,
  ApplyError,
  ApplyServices,
>(
  run: NightReviewRun,
  step: ReviewStep<ReadError, ReadServices, ApplyError, ApplyServices>
) {
  const store = yield* NightReviewStore;
  const runEventId = run.event.eventId;
  const state = yield* store.stateOf(step.name);
  if (state.lastRunEventId === runEventId && state.lastOutcome !== undefined) {
    return state.lastOutcome;
  }
  const endWithNoBatch = (result: "no_input" | "failed") => {
    const outcome = outcomeWithoutChanges(result, 0);
    return store
      .recordOutcome({ step: step.name, runEventId, outcome })
      .pipe(Effect.as(outcome));
  };
  const reviewNextBatch = Effect.gen(function* reviewNextBatchEffect() {
    const batch = yield* nextBatchOf(run, step, state);
    if (Option.isNone(batch)) {
      return yield* endWithNoBatch("no_input");
    }
    const { end, inputs } = batch.value;
    return yield* reviewBatch(run, step, batch.value).pipe(
      orWhenFailed(
        step.name,
        store.recordFailed({
          step: step.name,
          runEventId,
          inputs,
          inputEnd: end,
        })
      )
    );
  });
  return yield* reviewNextBatch.pipe(
    orWhenFailed(step.name, endWithNoBatch("failed"))
  );
});
