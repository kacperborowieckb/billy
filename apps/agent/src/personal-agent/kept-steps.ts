import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { listedCallsOfSteps } from "../receipt/listed-calls.ts";
import type { TargetLabels, Receipt } from "../receipt/receipt.ts";
import { Redactor } from "../tracing/redactor.ts";
import { AgentStorage } from "./agent-storage.ts";
import { withIntentCalls } from "./intent-steps.ts";
import { keepStoredInputs } from "./stored-inputs.ts";
import { withRecordedToolParts } from "./stored-turn.ts";
import { targetLabelsOfSteps } from "./target-labels.ts";
import { stepsNotKeptReason } from "./turn-failure.ts";
import { TurnProgress } from "./turn-progress.ts";

interface FinishedSteps {
  readonly eventId: string;
  readonly earlier: readonly ModelMessage[];
  readonly turnMessages: readonly ModelMessage[];
  readonly receiptOf: (
    steps: readonly ModelMessage[],
    labels: TargetLabels
  ) => Option.Option<Receipt>;
  readonly tools: AgentTools;
}

export const keepFinishedSteps = Effect.fnUntraced(function* keepFinishedSteps({
  eventId,
  earlier,
  turnMessages,
  receiptOf,
  tools,
}: FinishedSteps) {
  const progress = yield* TurnProgress;
  const redactor = yield* Redactor;
  const { database } = yield* AgentStorage;
  const recorded = yield* progress.completedFor(eventId);
  const finished = [
    ...earlier,
    ...withIntentCalls(
      withRecordedToolParts(
        turnMessages.map((message) => redactor.redactMessage(message)),
        recorded
      ),
      recorded,
      earlier
    ),
  ];
  const labels = yield* targetLabelsOfSteps(tools, eventId, finished);
  const replaced = progress.replaceSteps(eventId, finished);
  return yield* database
    .transaction(() =>
      replaced.pipe(
        Effect.tap((steps) =>
          progress
            .keepReceipt(
              eventId,
              receiptOf(steps, labels),
              listedCallsOfSteps(tools, steps)
            )
            .pipe(Effect.andThen(keepStoredInputs(tools, eventId, steps)))
        )
      )
    )
    .pipe(
      Effect.map(Option.some),
      Effect.tapCause((cause) => Effect.logWarning(stepsNotKeptReason, cause)),
      Effect.orElseSucceed(() => Option.none<readonly ModelMessage[]>())
    );
});
