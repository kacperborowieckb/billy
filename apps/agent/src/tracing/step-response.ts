import type { ModelMessage, ToolResultPart } from "ai";
import { Effect, Option, Schema } from "effect";

import { ModelMessageSchema } from "../model-gateway/model-message-schema.ts";
import type { ModelToolCall } from "../model-gateway/model-step.ts";
import { tracedMessageOf } from "./outside-read-traces.ts";
import type { Redactor } from "./redactor.ts";
import { messagesHashOf } from "./traced-request.ts";

export interface StepResponse {
  readonly hash: string;
  readonly messages: readonly ModelMessage[];
}

type ToolOutput = ToolResultPart["output"];

export type CallTexts = Pick<ModelToolCall, "callId" | "input" | "output">;

interface ToolPartChange {
  readonly inputOf: (input: unknown, call: CallTexts) => unknown;
  readonly outputOf: (output: ToolOutput, call: CallTexts) => ToolOutput;
}

const isModelMessage = Schema.is(ModelMessageSchema);

export const tracedResponseOf = Effect.fnUntraced(function* tracedResponseOf(
  messages: readonly ModelMessage[],
  redactor: Redactor["Service"]
) {
  return messages.every((message) => isModelMessage(message))
    ? ({
        hash: yield* messagesHashOf(messages),
        messages: messages.map((message) =>
          redactor.redactMessage(tracedMessageOf(message))
        ),
      } satisfies StepResponse)
    : undefined;
});

const withChangedToolParts = (
  messages: readonly ModelMessage[],
  calls: readonly CallTexts[],
  { inputOf, outputOf }: ToolPartChange
): readonly ModelMessage[] => {
  const callOf = (toolCallId: string) =>
    calls.find(({ callId }) => callId === toolCallId);
  return messages.map((message): ModelMessage => {
    if (message.role === "assistant" && typeof message.content !== "string") {
      return {
        ...message,
        content: message.content.map((part) => {
          const call =
            part.type === "tool-call" ? callOf(part.toolCallId) : undefined;
          return part.type === "tool-call" && call !== undefined
            ? { ...part, input: inputOf(part.input, call) }
            : part;
        }),
      };
    }
    if (message.role === "tool") {
      return {
        ...message,
        content: message.content.map((part) => {
          const call =
            part.type === "tool-result" ? callOf(part.toolCallId) : undefined;
          return part.type === "tool-result" && call !== undefined
            ? { ...part, output: outputOf(part.output, call) }
            : part;
        }),
      };
    }
    return message;
  });
};

const keptInToolCall = "[kept in the tool call]";

const decodeJson = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Json)
);

const jsonOrText = (text: string) =>
  Option.getOrElse(decodeJson(text), () => text);

const withoutCopies: ToolPartChange = {
  inputOf: (input, call) =>
    JSON.stringify(input) === call.input ? keptInToolCall : input,
  outputOf: (output, call) => {
    switch (output.type) {
      case "text":
      case "error-text": {
        return output.value === call.output
          ? { ...output, value: keptInToolCall }
          : output;
      }
      case "json":
      case "error-json": {
        return JSON.stringify(output.value) === call.output
          ? { ...output, value: keptInToolCall }
          : output;
      }
      default: {
        return output;
      }
    }
  },
};

const withCopies: ToolPartChange = {
  inputOf: (input, call) =>
    input === keptInToolCall ? jsonOrText(call.input) : input,
  outputOf: (output, call) => {
    switch (output.type) {
      case "text":
      case "error-text": {
        return output.value === keptInToolCall
          ? { ...output, value: call.output }
          : output;
      }
      case "json":
      case "error-json": {
        return output.value === keptInToolCall
          ? { ...output, value: jsonOrText(call.output) }
          : output;
      }
      default: {
        return output;
      }
    }
  },
};

export const withoutCallCopies = (
  messages: readonly ModelMessage[],
  calls: readonly CallTexts[]
) => withChangedToolParts(messages, calls, withoutCopies);

export const withCallCopies = (
  messages: readonly ModelMessage[],
  calls: readonly CallTexts[]
) => withChangedToolParts(messages, calls, withCopies);
