import type { ModelMessage } from "ai";
import { Effect } from "effect";

import { changesNothing } from "../approval/call-class.ts";
import { toolResultsOf } from "../approval/source-connections.ts";
import {
  handOverAfterOutsideTextMessage,
  handOverAfterWorkMessage,
} from "../background-job/hand-over-tool.ts";
import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import { pageMessageNeedsTextMessage } from "../billy-page/billy-pages-messages.ts";
import { pageMessageWaits } from "../billy-page/page-message-waits.ts";
import { Journal } from "../journal/journal.ts";
import type { JournalRecord } from "../journal/journal.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { ModelStep } from "../model-gateway/model-step.ts";
import { toolOfCall } from "../model-gateway/tool-of-call.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import { changesOperationKey } from "../receipt/changes-tool-names.ts";
import { isShownWithButton } from "../receipt/message-with-changes.ts";
import { savedOutsideAndNotDone, receiptItemsOf } from "../receipt/receipt.ts";
import type { OutsideChangesOfRun, ReceiptItem } from "../receipt/receipt.ts";
import { callKeyOf } from "../run-tools/call-names.ts";
import {
  reactToolName,
  reactionAfterFailureMessage,
  reactionBesideUnnamedChangeMessage,
} from "./react-tool.ts";
import {
  silenceAfterChangeMessage,
  silenceAfterFailureMessage,
  silenceBesideUnnamedChangeMessage,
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
  "ExtraBriefSet",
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
  readonly outsideChanges: OutsideChangesOfRun;
  readonly runWithoutOwnerWords: boolean;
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
  const tool = toolOfCall(tools, call);
  if (tool === undefined || callKeyOf(call) === changesOperationKey("undo")) {
    return false;
  }
  return callInput === "exact"
    ? changesNothing(tool, call.input)
    : tool.readsForEveryInput;
};

const isHousekeepingCall = (
  tools: AgentTools,
  call: { readonly toolName: string; readonly input: unknown }
) => toolOfCall(tools, call)?.isHousekeeping(call.input) === true;

const aChangingCallFailed = (
  tools: AgentTools,
  messages: readonly ModelMessage[],
  callInput: CallInput
) => {
  const failed = failedCallIdsOf(messages);
  return toolCallsOf(messages).some(
    (call) =>
      failed.has(call.toolCallId) &&
      !isReadCall(tools, call, callInput) &&
      !isHousekeepingCall(tools, call)
  );
};

const changedOnlyHousekeeping = (
  tools: AgentTools,
  messages: readonly ModelMessage[]
) => {
  const changes = toolCallsOf(messages).filter(
    (call) => toolOfCall(tools, call)?.changeOf(call.input) !== undefined
  );
  return (
    changes.length > 0 &&
    changes.every((call) => isHousekeepingCall(tools, call))
  );
};

const failedCases: ReadonlySet<ReceiptItem["case"]> = new Set([
  "not_done",
  "unconfirmed",
]);

const refusalOfAnswerTool = Effect.fnUntraced(function* refusalOfAnswerTool({
  eventId,
  name,
  steps,
  earlierMessages,
  tools,
  approvalWaits,
  textReplyNeeded,
  outsideChanges,
  runWithoutOwnerWords,
}: OutcomeToolCall) {
  if (approvalWaits) {
    return outcomeWhileApprovalWaitsMessage;
  }
  if (textReplyNeeded) {
    return textReplyNeededMessage;
  }
  const stepMessages = steps.flatMap((step) => step.responseMessages);
  const turnMessages = [...earlierMessages, ...stepMessages];
  const items = receiptItemsOf(
    tools,
    turnMessages,
    savedOutsideAndNotDone(outsideChanges)
  );
  const itemsToTell = items.filter(
    (item) => item.told !== undefined || isShownWithButton(item)
  );
  const changeFailed =
    aChangingCallFailed(tools, earlierMessages, "recorded") ||
    aChangingCallFailed(tools, stepMessages, "exact") ||
    itemsToTell.some((item) => failedCases.has(item.case));
  if (changeFailed) {
    return name === reactToolName
      ? reactionAfterFailureMessage
      : silenceAfterFailureMessage;
  }
  if (itemsToTell.length > 0) {
    return name === reactToolName
      ? reactionBesideUnnamedChangeMessage
      : silenceBesideUnnamedChangeMessage;
  }
  if (yield* pageMessageWaits(eventId)) {
    return pageMessageNeedsTextMessage;
  }
  if (
    name === reactToolName ||
    (runWithoutOwnerWords && changedOnlyHousekeeping(tools, turnMessages))
  ) {
    return;
  }
  if (items.length > 0) {
    return silenceAfterChangeMessage;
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

export type EndWithoutCall = "reply" | "reaction" | "text_needed";

export const endWithoutCallOf = Effect.fnUntraced(function* endWithoutCallOf(
  text: string,
  call: Omit<OutcomeToolCall, "name">
) {
  if (text.trim().length > 0) {
    return "reply" satisfies EndWithoutCall;
  }
  const silenceRefusal = yield* refusalOfOutcomeTool({
    ...call,
    name: staySilentToolName,
  });
  if (silenceRefusal === pageMessageNeedsTextMessage) {
    return "text_needed" satisfies EndWithoutCall;
  }
  const reactionRefusal = yield* refusalOfOutcomeTool({
    ...call,
    name: reactToolName,
  });
  const reactionAllowed =
    silenceRefusal === silenceAfterChangeMessage &&
    reactionRefusal === undefined;
  return (reactionAllowed ? "reaction" : "reply") satisfies EndWithoutCall;
});
