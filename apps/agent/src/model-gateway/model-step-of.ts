import type { LanguageModelUsage, ModelMessage, StepResult, ToolSet } from "ai";

import type {
  ApprovalRequestedCall,
  ModelStep,
  ModelToolCall,
  PendingToolCall,
} from "./model-step.ts";
import type { Usage } from "./usage-ledger.ts";

const usageOf = (usage: LanguageModelUsage): Usage => ({
  inputTokens: usage.inputTokens,
  outputTokens: usage.outputTokens,
  cachedInputTokens: usage.inputTokenDetails.cacheReadTokens,
  costUsd: undefined,
});

const stringify = (value: unknown) =>
  typeof value === "string" ? value : (JSON.stringify(value) ?? "null");

const errorMessageOf = (error: unknown) =>
  error instanceof Error ? error.message : stringify(error);

type StepContentPart = StepResult<ToolSet>["content"][number];

const deniedCallOf = (part: StepContentPart) =>
  part.type === "tool-approval-response" && !part.approved
    ? { toolCall: part.toolCall, reason: part.reason ?? "" }
    : undefined;

const isApprovalPart = (part: { readonly type: string }) =>
  part.type === "tool-approval-request" ||
  part.type === "tool-approval-response";

const withoutApprovalParts = (message: ModelMessage): ModelMessage => {
  if (message.role === "assistant" && typeof message.content !== "string") {
    return {
      ...message,
      content: message.content.filter((part) => !isApprovalPart(part)),
    };
  }
  if (message.role === "tool") {
    return {
      ...message,
      content: message.content.filter((part) => !isApprovalPart(part)),
    };
  }
  return message;
};

const toolCallsOf = (step: StepResult<ToolSet>): readonly ModelToolCall[] =>
  step.content.flatMap((part): ModelToolCall[] => {
    if (part.type === "tool-result") {
      return [
        {
          callId: part.toolCallId,
          name: part.toolName,
          input: stringify(part.input),
          output: stringify(part.output),
          failed: false,
        },
      ];
    }
    const denied = deniedCallOf(part);
    if (denied !== undefined) {
      return [
        {
          callId: denied.toolCall.toolCallId,
          name: denied.toolCall.toolName,
          input: stringify(denied.toolCall.input),
          output: denied.reason,
          failed: true,
        },
      ];
    }
    if (part.type === "tool-error") {
      return [
        {
          callId: part.toolCallId,
          name: part.toolName,
          input: stringify(part.input),
          output: errorMessageOf(part.error),
          failed: true,
        },
      ];
    }
    return [];
  });

const answeredCallIdOf = (part: StepContentPart) =>
  part.type === "tool-result" || part.type === "tool-error"
    ? part.toolCallId
    : deniedCallOf(part)?.toolCall.toolCallId;

const ownerApprovalRequestOf = (part: StepContentPart) =>
  part.type === "tool-approval-request" && part.isAutomatic !== true
    ? part
    : undefined;

const requestedCallOf = (
  part: StepContentPart,
  reopenedCallIds: ReadonlySet<string>
): readonly ApprovalRequestedCall[] => {
  if (part.type === "tool-call" && reopenedCallIds.has(part.toolCallId)) {
    return [
      { callId: part.toolCallId, name: part.toolName, input: part.input },
    ];
  }
  const request = ownerApprovalRequestOf(part);
  return request === undefined
    ? []
    : [
        {
          callId: request.toolCall.toolCallId,
          name: request.toolCall.toolName,
          input: request.toolCall.input,
          ...(request.reason === undefined
            ? {}
            : { reviewerReason: request.reason }),
        },
      ];
};

export const approvalRequestedCallsOf = (
  step: StepResult<ToolSet>,
  reopenedCallIds: ReadonlySet<string>
): readonly ApprovalRequestedCall[] => {
  const callOrder = step.content.flatMap((part) =>
    part.type === "tool-call" ? [part.toolCallId] : []
  );
  return step.content
    .flatMap((part) => requestedCallOf(part, reopenedCallIds))
    .toSorted(
      (left, right) =>
        callOrder.indexOf(left.callId) - callOrder.indexOf(right.callId)
    );
};

export const pendingToolCallsOf = (
  step: StepResult<ToolSet>
): readonly PendingToolCall[] => {
  const answered = new Set([
    ...step.content.map(answeredCallIdOf),
    ...step.content.map(
      (part) => ownerApprovalRequestOf(part)?.toolCall.toolCallId
    ),
  ]);
  return step.content.flatMap((part) =>
    part.type === "tool-call" && !answered.has(part.toolCallId)
      ? [
          {
            callId: part.toolCallId,
            name: part.toolName,
            input: stringify(part.input),
          },
        ]
      : []
  );
};

const withoutResultsOf = (
  message: ModelMessage,
  callIds: ReadonlySet<string>
): readonly ModelMessage[] => {
  if (message.role !== "tool") {
    return [message];
  }
  const content = message.content.filter(
    (part) => part.type !== "tool-result" || !callIds.has(part.toolCallId)
  );
  return content.length === 0 ? [] : [{ ...message, content }];
};

export const reopenedCalls = (
  steps: readonly ModelStep[],
  callIds: ReadonlySet<string>
): readonly ModelStep[] => {
  const last = steps.at(-1);
  if (last === undefined || callIds.size === 0) {
    return steps;
  }
  return [
    ...steps.slice(0, -1),
    {
      ...last,
      toolCalls: last.toolCalls.filter(({ callId }) => !callIds.has(callId)),
      responseMessages: last.responseMessages.flatMap((message) =>
        withoutResultsOf(message, callIds)
      ),
    },
  ];
};

export const modelStepOf = (
  step: StepResult<ToolSet>,
  calledAtMillis: number
): ModelStep => ({
  usage: usageOf(step.usage),
  calledAtMillis,
  toolCalls: toolCallsOf(step),
  responseMessages: step.response.messages.map(withoutApprovalParts),
});
