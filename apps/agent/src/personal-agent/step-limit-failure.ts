import type { ModelMessage } from "ai";
import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { listedCallsOfSteps } from "../receipt/listed-calls.ts";
import { savedOutsideAndNotDone, receiptOf } from "../receipt/receipt.ts";
import { trustOfOwnerWords } from "../work-log/work-log-entry.ts";
import { endRunOfTurn } from "../work-log/work-log-run.ts";
import type { ModelTurnKind } from "./model-turn-kind.ts";
import type { ModelTurnResult } from "./model-turn-result.ts";
import { keepStoredInputs } from "./stored-inputs.ts";
import { unanswered } from "./stored-turn.ts";
import { targetLabelsOfSteps } from "./target-labels.ts";
import type { TurnFailure } from "./turn-failure.ts";
import { recordUnmeasuredTurnFailure } from "./turn-metric.ts";
import { callIdsOf, TurnProgress } from "./turn-progress.ts";
import { stepLimitReason } from "./turn-record.ts";
import type { TurnSession } from "./turn-session.ts";

interface StepLimitFailure<Failure, Requirements> {
  readonly ownerId: OwnerId;
  readonly session: TurnSession;
  readonly kind: ModelTurnKind<Failure, Requirements>;
  readonly earlier: readonly ModelMessage[];
  readonly behavior: BehaviorConfig;
}

export const failAtStepLimit = Effect.fnUntraced(function* failAtStepLimit<
  Failure,
  Requirements,
>({
  ownerId,
  session,
  kind,
  earlier,
  behavior,
}: StepLimitFailure<Failure, Requirements>) {
  const { eventId } = kind.event;
  const progress = yield* TurnProgress;
  yield* progress.keepReceipt(
    eventId,
    receiptOf({
      tools: kind.tools,
      steps: earlier,
      scope: savedOutsideAndNotDone({
        outsideCalls: new Set([
          ...callIdsOf(yield* progress.outsideChangesFor(eventId)),
          ...(yield* progress.grantedCallsFor(eventId)).keys(),
        ]),
        readOutsideText:
          kind.trustLevel === "untrusted" ||
          holdsUntrustedContent([kind.inputs, earlier]),
      }),
      maxItems: behavior.maxReceiptItems,
      labels: yield* targetLabelsOfSteps(kind.tools, eventId, earlier),
    }),
    listedCallsOfSteps(kind.tools, earlier)
  );
  yield* keepStoredInputs(kind.tools, eventId, earlier);
  yield* session.commit({
    eventId,
    turnContext: (yield* progress.turnContextFor(eventId))?.text,
    inputs: kind.inputs,
    steps: earlier,
    ending: unanswered,
    trustLevel: kind.trustLevel,
    ownTrustLevel: kind.trustLevel,
  });
  yield* endRunOfTurn(
    kind.workLogRun,
    { ending: unanswered, trust: trustOfOwnerWords },
    behavior
  );
  const failure: TurnFailure = {
    kind: "step_limit",
    reason: stepLimitReason(behavior.maxToolSteps),
    modelId: (yield* ModelGateway).modelIdOf(kind.task),
  };
  yield* recordUnmeasuredTurnFailure({
    ownerId,
    eventId,
    result: "model_failed",
    failure,
  });
  return { _tag: "Failed", failure } satisfies ModelTurnResult;
});
