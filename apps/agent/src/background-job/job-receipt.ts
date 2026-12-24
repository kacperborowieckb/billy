import type { ModelMessage } from "ai";
import { DateTime, Effect, Option, Schema } from "effect";

import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { TrustLevel } from "../notes/note.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { targetLabelsOfSteps } from "../personal-agent/target-labels.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { listedCallsOfSteps } from "../receipt/listed-calls.ts";
import {
  isShownWithButton,
  messageWithChanges,
} from "../receipt/message-with-changes.ts";
import {
  changesOfJob,
  receiptAfter,
  ReceiptSchema,
  receiptOf,
} from "../receipt/receipt.ts";
import type { Receipt, ReceiptItem } from "../receipt/receipt.ts";
import { backgroundJobMessages } from "./background-job-schema.ts";
import { keepUntoldJobChanges } from "./untold-job-changes.ts";

export const jobSendLead = "For this work, I am about to send:";

const JobReceiptJsonSchema = Schema.fromJsonString(
  Schema.Struct({ eventId: Schema.String, receipt: ReceiptSchema })
);

const encodeJobReceipt = Schema.encodeSync(JobReceiptJsonSchema);

export const decodeJobReceipt =
  Schema.decodeUnknownOption(JobReceiptJsonSchema);

const changeIdOf = (eventId: string, { items }: Receipt) => {
  const [first] = items;
  return `${eventId}:receipt:${first.callId ?? first.ownerLine}`;
};

const receiptOfSome = (
  { items }: Receipt,
  isWanted: (item: ReceiptItem) => boolean
): Option.Option<Receipt> => {
  const [first, ...rest] = items.filter(isWanted);
  return first === undefined
    ? Option.none()
    : Option.some({ items: [first, ...rest] });
};

interface JobTurnReceipt {
  readonly jobId: string;
  readonly eventId: string;
  readonly trustLevel: TrustLevel;
}

const queueStoppableSends = Effect.fnUntraced(function* queueStoppableSends(
  { jobId, eventId, trustLevel }: JobTurnReceipt,
  sends: Receipt
) {
  const { database } = yield* AgentStorage;
  yield* database
    .insert(backgroundJobMessages)
    .values({
      messageId: changeIdOf(eventId, sends),
      jobId,
      kind: "receipt",
      text: messageWithChanges(jobSendLead, Option.some(sends)),
      approvalsEventId: null,
      trustLevel,
      sendAt: DateTime.formatIso(yield* DateTime.now),
      state: "waiting",
      fileId: null,
      receipt: encodeJobReceipt({ eventId, receipt: sends }),
    })
    .onConflictDoNothing();
});

interface FinishedJobTurn extends JobTurnReceipt {
  readonly tools: AgentTools;
  readonly steps: readonly ModelMessage[];
}

export const keepJobTurnReceipt = Effect.fnUntraced(
  function* keepJobTurnReceipt({ tools, steps, ...turn }: FinishedJobTurn) {
    const { jobId, eventId, trustLevel } = turn;
    const progress = yield* TurnProgress;
    const { database } = yield* AgentStorage;
    const receipt = receiptOf({
      tools,
      steps,
      scope: changesOfJob({ readOutsideText: trustLevel === "untrusted" }),
      labels: yield* targetLabelsOfSteps(tools, eventId, steps),
    });
    return yield* database.transaction(() =>
      Effect.gen(function* keepUntoldChanges() {
        const untold = receiptAfter(
          yield* progress.receiptFor(eventId),
          receipt
        );
        yield* progress.keepReceipt(
          eventId,
          receipt,
          listedCallsOfSteps(tools, steps)
        );
        const sends = Option.flatMap(untold, (kept) =>
          receiptOfSome(kept, isShownWithButton)
        );
        const changes = Option.flatMap(untold, (kept) =>
          receiptOfSome(kept, ({ told }) => told !== undefined)
        );
        if (Option.isSome(changes)) {
          yield* keepUntoldJobChanges({
            changeId: changeIdOf(eventId, changes.value),
            jobId,
            eventId,
            receipt: changes.value,
          });
        }
        if (Option.isSome(sends)) {
          yield* queueStoppableSends(turn, sends.value);
        }
        return Option.isSome(sends);
      })
    );
  }
);
