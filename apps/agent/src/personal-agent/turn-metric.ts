import { Clock, Effect } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import type { OperatorMetric } from "../tracing/operator-metrics.ts";
import type { FailureKind, OutcomeKind } from "./storage-values.ts";
import type { TurnFailure } from "./turn-failure.ts";
import { stepsOf, usageOfOutcome } from "./turn-record.ts";
import type { ModelOutcome } from "./turn-record.ts";

interface TurnMetricInput {
  readonly ownerId: OwnerId;
  readonly eventId: string;
  readonly outcome: ModelOutcome;
  readonly result: Extract<OperatorMetric, { kind: "turn" }>["result"];
  readonly outcomeKind?: OutcomeKind | undefined;
  readonly failureKind?: FailureKind | undefined;
  readonly startedAt: number;
  readonly restartCount?: number;
}

export const recordTurnMetric = ({
  ownerId,
  eventId,
  outcome,
  result,
  outcomeKind,
  failureKind,
  startedAt,
  restartCount = 0,
}: TurnMetricInput) =>
  Effect.gen(function* recordTurnMetricEffect() {
    const metrics = yield* OperatorMetrics;
    const now = yield* Clock.currentTimeMillis;
    yield* metrics.record({
      kind: "turn",
      ownerId,
      eventId,
      result,
      outcome: outcomeKind,
      failureKind,
      latencyMillis: now - startedAt,
      modelId:
        outcome._tag === "Replied"
          ? outcome.reply.modelId
          : outcome.error.modelId,
      usage: usageOfOutcome(outcome),
      stepCount: stepsOf(outcome).length,
      toolCallCount: stepsOf(outcome).flatMap((step) => step.toolCalls).length,
      restartCount,
    });
  });

interface UnmeasuredFailure {
  readonly ownerId: OwnerId;
  readonly eventId: string;
  readonly result: Extract<OperatorMetric, { kind: "turn" }>["result"];
  readonly failure: TurnFailure;
}

export const recordUnmeasuredTurnFailure = ({
  ownerId,
  eventId,
  result,
  failure,
}: UnmeasuredFailure) =>
  OperatorMetrics.pipe(
    Effect.flatMap((metrics) =>
      metrics.record({
        kind: "turn",
        ownerId,
        eventId,
        result,
        outcome: undefined,
        failureKind: failure.kind,
        latencyMillis: 0,
        modelId: failure.modelId ?? "",
        usage: undefined,
        stepCount: 0,
        toolCallCount: 0,
        restartCount: 0,
      })
    )
  );
