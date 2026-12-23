import { Effect } from "effect";

import { goalReview } from "../goal-plan/goal-review.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import { wakeReasonOfStop } from "../personal-agent/wake-reason-of-run.ts";
import { Schedules } from "../schedule/schedules.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import { goalHelpReview } from "./goal-help-review.ts";
import { habitReview } from "./habit-review.ts";
import { memoryReview } from "./memory-review.ts";
import { nightReviewResults } from "./night-review-values.ts";
import type { NightReviewStepName } from "./night-review-values.ts";
import { outcomeReview } from "./outcome-review.ts";
import type { NightReviewRun } from "./review-step.ts";
import { runReviewStep } from "./run-review-step.ts";
import { changeCountOf } from "./step-outcome.ts";
import type { StepOutcome } from "./step-outcome.ts";

interface FinishedReviewStep extends StepOutcome {
  readonly step: NightReviewStepName;
}

const resultOfRun = (steps: readonly FinishedReviewStep[]) =>
  nightReviewResults.find((result) =>
    steps.some((step) => step.result === result)
  ) ?? "no_input";

const reasonOfResult = {
  failed: "failed",
  cost_limit: "cost_limit",
  cost_budget: "budget",
  changed: "work_done",
  no_change: "nothing_useful",
  no_input: "nothing_new",
} satisfies Record<
  Exclude<(typeof nightReviewResults)[number], "stopped">,
  WakeReason
>;

const totalOf = (
  steps: readonly FinishedReviewStep[],
  countOf: (step: FinishedReviewStep) => number
) => steps.reduce((total, step) => total + countOf(step), 0);

const changesOfStep = (
  steps: readonly FinishedReviewStep[],
  name: NightReviewStepName
) =>
  totalOf(
    steps.filter(({ step }) => step === name),
    changeCountOf
  );

const settleRun = Effect.fnUntraced(function* settleRun(
  { event }: NightReviewRun,
  steps: readonly FinishedReviewStep[]
) {
  const { database } = yield* AgentStorage;
  const inbox = yield* Inbox;
  const schedules = yield* Schedules;
  const traces = yield* TurnTraces;
  yield* database.transaction(() =>
    traces
      .record({
        task: "night_review",
        eventId: event.eventId,
        result:
          resultOfRun(steps) === "failed"
            ? "night_review_failed"
            : "night_review_ran",
        scheduleId: event.scheduleId,
        dueAt: event.dueAt,
        reviewSteps: steps,
      })
      .pipe(
        Effect.andThen(
          schedules.complete(event.scheduleId, event.dueAt, event.eventId)
        ),
        Effect.andThen(inbox.markDone([event]))
      )
  );
});

export const runNightReview = Effect.fnUntraced(function* runNightReview(
  run: NightReviewRun
) {
  const metrics = yield* OperatorMetrics;
  const steps: readonly FinishedReviewStep[] = [
    { step: "memory", ...(yield* runReviewStep(run, memoryReview)) },
    { step: "outcomes", ...(yield* runReviewStep(run, outcomeReview)) },
    { step: "goal_help", ...(yield* runReviewStep(run, goalHelpReview)) },
    { step: "habits", ...(yield* runReviewStep(run, habitReview)) },
    { step: "goals", ...(yield* runReviewStep(run, goalReview)) },
  ];
  yield* settleRun(run, steps);
  yield* metrics.record({
    kind: "night_review",
    ownerId: run.ownerId,
    eventId: run.event.eventId,
    result: resultOfRun(steps),
    changes:
      changesOfStep(steps, "memory") +
      changesOfStep(steps, "habits") +
      changesOfStep(steps, "goals"),
    labels:
      changesOfStep(steps, "outcomes") + changesOfStep(steps, "goal_help"),
    dropped: totalOf(steps, ({ dropped }) => dropped),
    inputs: totalOf(steps, ({ inputs }) => inputs),
  });
  const result = resultOfRun(steps);
  return result === "stopped"
    ? yield* wakeReasonOfStop
    : reasonOfResult[result];
});
