import type { ModelMessage } from "ai";
import { DateTime, Effect, Option, Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { TrustLevel } from "../notes/note.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { targetLabelsOfSteps } from "../personal-agent/target-labels.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import {
  everyChange,
  messageWithReceipt,
  ReceiptSchema,
  receiptOf,
  undoableCallsOf,
} from "../receipt/receipt.ts";
import type { Receipt } from "../receipt/receipt.ts";
import { backgroundJobMessages } from "./background-job-schema.ts";

export const jobReceiptLead =
  "While I work on what you asked for, I made these changes:";

const JobReceiptJsonSchema = Schema.fromJsonString(
  Schema.Struct({ eventId: Schema.String, receipt: ReceiptSchema })
);

const encodeJobReceipt = Schema.encodeSync(JobReceiptJsonSchema);

export const decodeJobReceipt =
  Schema.decodeUnknownOption(JobReceiptJsonSchema);

const messageIdOf = (eventId: string, { items }: Receipt) => {
  const [first] = items;
  return `${eventId}:receipt:${first.callId ?? first.ownerLine}`;
};

interface JobTurnChanges {
  readonly jobId: string;
  readonly eventId: string;
  readonly tools: AgentTools;
  readonly steps: readonly ModelMessage[];
  readonly trustLevel: TrustLevel;
  readonly behavior: Pick<BehaviorConfig, "maxReceiptItems">;
}

export const queueJobTurnReceipt = Effect.fnUntraced(
  function* queueJobTurnReceipt({
    jobId,
    eventId,
    tools,
    steps,
    trustLevel,
    behavior,
  }: JobTurnChanges) {
    const receipt = receiptOf({
      tools,
      steps,
      scope: everyChange,
      maxItems: behavior.maxReceiptItems,
      labels: yield* targetLabelsOfSteps(tools, eventId, steps),
    });
    yield* (yield* TurnProgress).keepReceipt(
      eventId,
      receipt,
      undoableCallsOf(tools, steps)
    );
    if (Option.isNone(receipt)) {
      return false;
    }
    const { database } = yield* AgentStorage;
    yield* database
      .insert(backgroundJobMessages)
      .values({
        messageId: messageIdOf(eventId, receipt.value),
        jobId,
        kind: "receipt",
        text: messageWithReceipt(jobReceiptLead, receipt),
        approvalsEventId: null,
        trustLevel,
        sendAt: DateTime.formatIso(yield* DateTime.now),
        state: "waiting",
        fileId: null,
        receipt: encodeJobReceipt({ eventId, receipt: receipt.value }),
      })
      .onConflictDoNothing();
    return true;
  }
);
