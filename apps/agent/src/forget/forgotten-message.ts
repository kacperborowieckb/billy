import type { ModelMessage, ToolCallPart, ToolResultPart } from "ai";
import { Option, Schema } from "effect";

import { ModelMessageJsonSchema } from "../model-gateway/model-message-schema.ts";
import { removedInputStub } from "../model-gateway/stored-input.ts";
import {
  assistantPartsOf,
  isToolCall,
  storedToolNameOf,
  toolCallStatusOf,
} from "../personal-agent/tool-steps.ts";
import { forgottenText } from "./forget-stub.ts";

const decodeMessage = Schema.decodeUnknownOption(ModelMessageJsonSchema);
const encodeMessage = Schema.encodeSync(ModelMessageJsonSchema);

const forgottenReply: ModelMessage = {
  role: "assistant",
  content: forgottenText,
};

const forgottenCall = ({
  toolCallId,
  toolName,
}: ToolCallPart): ToolCallPart => ({
  type: "tool-call",
  toolCallId,
  toolName: storedToolNameOf(toolName),
  input: removedInputStub,
});

const forgottenResult = ({
  toolCallId,
  toolName,
  output,
}: ToolResultPart): ToolResultPart => ({
  type: "tool-result",
  toolCallId,
  toolName: storedToolNameOf(toolName),
  output: {
    type: toolCallStatusOf(output) === "failed" ? "error-text" : "text",
    value: forgottenText,
  },
});

export const forgottenMessageOf = (message: ModelMessage): ModelMessage => {
  if (message.role === "user") {
    return { role: "user", content: forgottenText };
  }
  if (message.role === "tool") {
    return {
      role: "tool",
      content: message.content
        .filter((part) => part.type === "tool-result")
        .map(forgottenResult),
    };
  }
  const calls = assistantPartsOf(message).filter(isToolCall);
  return calls.length === 0
    ? forgottenReply
    : { role: "assistant", content: calls.map(forgottenCall) };
};

export const forgottenStoredMessageOf = (message: string) =>
  encodeMessage(
    decodeMessage(message).pipe(
      Option.map(forgottenMessageOf),
      Option.getOrElse(() => forgottenReply)
    )
  );
