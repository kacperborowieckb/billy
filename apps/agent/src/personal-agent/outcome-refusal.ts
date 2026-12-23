import type { ModelMessage } from "ai";
import { Effect } from "effect";

import { changesNothing } from "../approval/call-class.ts";
import { toolResultsOf } from "../approval/source-connections.ts";
import {
  handOverAfterOutsideTextMessage,
  handOverAfterWorkMessage,
} from "../background-job/hand-over-tool.ts";
import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import { Journal } from "../journal/journal.ts";
import type { JournalRecord } from "../journal/journal.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { ModelStep } from "../model-gateway/model-step.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import { savedOutsideAndNotDone, receiptItemsOf } from "../receipt/receipt.ts";
import { undoReceiptItemToolName } from "../receipt/undo-receipt-item-tool.ts";
import {
  reactToolName,
  reactionAfterFailureMessage,
  reactionBesideReceiptMessage,
} from "./react-tool.ts";
import {
  silenceAfterChangeMessage,
  silenceAfterFailureMessage,
  silenceBesideReceiptMessage,
  staySilentToolName,
} from "./stay-silent-tool.ts";

export const unknownOutcomeToolMessage =
  "This tool is not available. Answer the Owner with a text.";

export const outcomeWhileApprovalWaitsMessage =
  "A call in this Turn waits for the Owner's Approval, so the Owner must get a text reply with the Approval buttons. Answer the Owner with a short text that says what waits for their Approval.";

export const textReplyNeededMessage =
  "The Owner waits for the outcome of the call that they approved, so the Owner must get a text reply. Answer the Owner with a short text.";

const ownerDataChanges: ReadonlySet<JournalRecord["_tag"]> = new Set([
  "NoteCaptured",
  "NoteUpdated",
  "OpenLoopOpened",
  "OpenLoopChanged",
  "OpenLoopClosed",
  "ProfileEntryAdded",
  "ProfileEntryRemoved",
  "ScheduleSet",
  "ScheduleChanged",
  "ScheduleCancelled",
  "BriefCreated",
  "OwnerPreferenceChanged",
  "ProactiveMuteChanged",
]);

const outcomeToolNames: ReadonlySet<string> = new Set([
  staySilentToolName,
  reactToolName,
  startBackgroundJobToolName,
]);

export interface OutcomeToolCall {
  readonly eventId: string;
  readonly name: string;
  readonly steps: readonly ModelStep[];
  readonly earlierMessages: readonly ModelMessage[];
  readonly tools: AgentTools;
  readonly approvalWaits: boolean;
  readonly textReplyNeeded: boolean;
  readonly outsideChanges: ReadonlySet<string>;
}

const failedOutputTypes: ReadonlySet<string> = new Set([
  "error-text",
  "error-json",
  "execution-denied",
]);

const failedCallIdsOf = (messages: readonly ModelMessage[]) =>
  new Set(
    messages.flatMap((message) =>
      message.role === "tool"
        ? message.content.flatMap((part) =>
            part.type === "tool-result" &&
            failedOutputTypes.has(part.output.type)
              ? [part.toolCallId]
              : []
          )
        : []
    )
  );

const toolCallsOf = (messages: readonly ModelMessage[]) =>
  messages.flatMap((message) =>
    message.role === "assistant" && typeof message.content !== "string"
      ? message.content.flatMap((part) =>
          part.type === "tool-call" ? [part] : []
        )
      : []
  );

type CallInput = "exact" | "recorded";

const isReadCall = (
  tools: AgentTools,
  call: { readonly toolName: string; readonly input: unknown },
  callInput: CallInput
) => {
  const tool = toolNamed(tools, call.toolName);
  if (tool === undefined || call.toolName === undoReceiptItemToolName) {
    return false;
  }
  return callInput === "exact"
    ? changesNothing(tool, call.input)
    : tool.readsForEveryInput;
};

const aChangingCallFailed = (
  tools: AgentTools,
  messages: readonly ModelMessage[],
  callInput: CallInput
) => {
  const failed = failedCallIdsOf(messages);
  return toolCallsOf(messages).some(
    (call) => failed.has(call.toolCallId) && !isReadCall(tools, call, callInput)
  );
};

const refusalOfAnswerTool = Effect.fnUntraced(function* refusalOfAnswerTool({
  eventId,
  name,
  steps,
  earlierMessages,
  tools,
  approvalWaits,
  textReplyNeeded,
  outsideChanges,
}: OutcomeToolCall) {
  if (approvalWaits) {
    return outcomeWhileApprovalWaitsMessage;
  }
  if (textReplyNeeded) {
    return textReplyNeededMessage;
  }
  const stepMessages = steps.flatMap((step) => step.responseMessages);
  const items = receiptItemsOf(
    tools,
    [...earlierMessages, ...stepMessages],
    savedOutsideAndNotDone(outsideChanges)
  );
  const changeFailed =
    aChangingCallFailed(tools, earlierMessages, "recorded") ||
    aChangingCallFailed(tools, stepMessages, "exact") ||
    items.some((item) => item.case !== "done" && item.case !== "undone");
  if (changeFailed) {
    return name === reactToolName
      ? reactionAfterFailureMessage
      : silenceAfterFailureMessage;
  }
  if (items.length > 0) {
    return name === reactToolName
      ? reactionBesideReceiptMessage
      : silenceBesideReceiptMessage;
  }
  if (name === reactToolName) {
    return;
  }
  const journal = yield* Journal;
  const entries = yield* journal.readForEvent(eventId);
  return entries.some((entry) => ownerDataChanges.has(entry.record._tag))
    ? silenceAfterChangeMessage
    : undefined;
});

const refusalOfHandOver = Effect.fnUntraced(function* refusalOfHandOver(
  call: OutcomeToolCall
) {
  const results = toolResultsOf([
    ...call.earlierMessages,
    ...call.steps.flatMap((step) => step.responseMessages),
  ]);
  if (results.some(({ output }) => holdsUntrustedContent(output))) {
    return handOverAfterOutsideTextMessage;
  }
  const refusal = yield* refusalOfAnswerTool({
    ...call,
    name: staySilentToolName,
  });
  return refusal === undefined ? undefined : handOverAfterWorkMessage;
});

export const refusalOfOutcomeTool = Effect.fnUntraced(
  function* refusalOfOutcomeTool(call: OutcomeToolCall) {
    if (!(call.name in call.tools) || !outcomeToolNames.has(call.name)) {
      return unknownOutcomeToolMessage;
    }
    return call.name === startBackgroundJobToolName
      ? yield* refusalOfHandOver(call)
      : yield* refusalOfAnswerTool(call);
  }
);

export const defaultReactionAllowed = Effect.fnUntraced(
  function* defaultReactionAllowed(call: Omit<OutcomeToolCall, "name">) {
    const silenceRefusal = yield* refusalOfOutcomeTool({
      ...call,
      name: staySilentToolName,
    });
    const reactionRefusal = yield* refusalOfOutcomeTool({
      ...call,
      name: reactToolName,
    });
    return (
      silenceRefusal === silenceAfterChangeMessage &&
      reactionRefusal === undefined
    );
  }
);
