import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { Receipt } from "../receipt/receipt.ts";
import { undoableCallsOf } from "../receipt/receipt.ts";
import { Redactor } from "../tracing/redactor.ts";
import { AgentStorage } from "./agent-storage.ts";
import { keepStoredInputs } from "./stored-inputs.ts";
import { withRecordedToolParts } from "./stored-turn.ts";
import { stepsNotKeptReason } from "./turn-failure.ts";
import { TurnProgress } from "./turn-progress.ts";

interface FinishedSteps {
  readonly eventId: string;
  readonly earlier: readonly ModelMessage[];
  readonly turnMessages: readonly ModelMessage[];
  readonly receiptOf: (
    steps: readonly ModelMessage[]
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
  const replaced = progress.replaceSteps(eventId, [
    ...earlier,
    ...withRecordedToolParts(
      turnMessages.map((message) => redactor.redactMessage(message)),
      recorded
    ),
  ]);
  return yield* database
    .transaction(() =>
      replaced.pipe(
        Effect.tap((steps) =>
          progress
            .keepReceipt(
              eventId,
              receiptOf(steps),
              undoableCallsOf(tools, steps)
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
