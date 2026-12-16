import type {
  AssistantContent,
  ModelMessage,
  ToolCallPart,
  ToolResultPart,
} from "ai";
import { Schema } from "effect";

import { pendingApprovalIdOfOutput } from "../approval/draft-approval.ts";
import { callNameOf } from "../settings/settings-names.ts";
import type { SettingsCall } from "../settings/settings-names.ts";

export type ToolOutput = ToolResultPart["output"];

const isRecordId = Schema.is(Schema.String.pipe(Schema.check(Schema.isUUID())));

const collectIds = (
  value: unknown,
  idKey: "noteId" | "fileId",
  found: Set<string>
): void => {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectIds(item, idKey, found);
    }
    return;
  }
  if (typeof value !== "object" || value === null) {
    return;
  }
  for (const [key, field] of Object.entries(value)) {
    if (key === idKey && isRecordId(field)) {
      found.add(field);
    } else {
      collectIds(field, idKey, found);
    }
  }
};

const idsOf = (
  value: unknown,
  idKey: "noteId" | "fileId"
): readonly string[] => {
  const found = new Set<string>();
  collectIds(value, idKey, found);
  return [...found];
};

export const noteIdsOf = (value: unknown) => idsOf(value, "noteId");

export const fileIdsOf = (value: unknown) => idsOf(value, "fileId");

const failedOutputTypes: ReadonlySet<ToolOutput["type"]> = new Set([
  "error-text",
  "error-json",
  "execution-denied",
]);

export const toolCallStatusOf = (output: ToolOutput | undefined) => {
  if (output === undefined) {
    return "no result";
  }
  if (failedOutputTypes.has(output.type)) {
    return "failed";
  }
  const pendingApprovalId =
    output.type === "text"
      ? pendingApprovalIdOfOutput(output.value)
      : undefined;
  return pendingApprovalId === undefined
    ? "done"
    : `waits for Approval ${pendingApprovalId}`;
};

const isToolName = Schema.is(
  Schema.String.pipe(
    Schema.check(Schema.isPattern(/^[a-z]+(?:_[a-z]+){0,3}$/u))
  )
);

export const storedToolNameOf = (toolName: string) =>
  isToolName(toolName) ? toolName : "unknown_tool";

export const storedCallNameOf = ({ toolName, input }: SettingsCall) =>
  callNameOf({ toolName: storedToolNameOf(toolName), input });

export const toolOutputsOf = (steps: readonly ModelMessage[]) => {
  const outputs = new Map<string, ToolOutput>();
  for (const message of steps) {
    if (message.role === "tool") {
      for (const part of message.content) {
        if (part.type === "tool-result") {
          outputs.set(part.toolCallId, part.output);
        }
      }
    }
  }
  return outputs;
};

export const toolOutputsOfTool = (
  steps: readonly ModelMessage[],
  toolName: string
): readonly unknown[] =>
  steps.flatMap((message) =>
    message.role === "tool"
      ? message.content.flatMap((part) =>
          part.type === "tool-result" &&
          part.toolName === toolName &&
          part.output.type === "json"
            ? [part.output.value]
            : []
        )
      : []
  );

type AssistantPart = Exclude<AssistantContent, string>[number];

export const assistantPartsOf = (
  message: ModelMessage
): readonly AssistantPart[] => {
  if (message.role !== "assistant") {
    return [];
  }
  return typeof message.content === "string"
    ? [{ type: "text", text: message.content }]
    : message.content;
};

export const isToolCall = (part: AssistantPart): part is ToolCallPart =>
  part.type === "tool-call";
