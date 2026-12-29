import type { ModelMessage, ToolCallPart, ToolResultPart } from "ai";
import { Option, Predicate } from "effect";

import { keptValuesOfRemovedInput } from "../model-gateway/stored-input.ts";
import type { ToolOutput } from "./tool-steps.ts";

type KeptValues = Readonly<Record<string, unknown>>;

const withoutSquareBrackets = (json: string) =>
  json.replaceAll("[", "(").replaceAll("]", ")");

const keptValuesText = (kept: KeptValues) =>
  Object.keys(kept).length === 0
    ? ""
    : ` Values that code kept: ${withoutSquareBrackets(JSON.stringify(kept))}.`;

export const removedInputStubTextOf = (kept: KeptValues) =>
  `[Input of this call removed from the history, so the call shows an empty input.${keptValuesText(kept)} A new call needs the full input that its tool asks for]`;

const withStub = (output: ToolOutput, stub: string): ToolOutput => {
  switch (output.type) {
    case "text":
    case "error-text": {
      return { ...output, value: `${output.value}\n${stub}` };
    }
    case "json":
    case "error-json": {
      return Predicate.isObject(output.value)
        ? { ...output, value: { ...output.value, inputStub: stub } }
        : {
            type: output.type === "json" ? "text" : "error-text",
            value: `${JSON.stringify(output.value)}\n${stub}`,
          };
    }
    case "content": {
      return {
        ...output,
        value: [...output.value, { type: "text", text: stub }],
      };
    }
    default: {
      return output;
    }
  }
};

export const makeRemovedInputStubber = () => {
  const stubs = new Map<string, string>();
  const callWithoutMark = (call: ToolCallPart): ToolCallPart => {
    const kept = keptValuesOfRemovedInput(call.input);
    if (Option.isNone(kept)) {
      stubs.delete(call.toolCallId);
      return call;
    }
    stubs.set(call.toolCallId, removedInputStubTextOf(kept.value));
    return { ...call, input: {} };
  };
  const resultWithStub = (result: ToolResultPart): ToolResultPart => {
    const stub = stubs.get(result.toolCallId);
    return stub === undefined
      ? result
      : { ...result, output: withStub(result.output, stub) };
  };
  return (message: ModelMessage): ModelMessage => {
    if (message.role === "assistant" && typeof message.content !== "string") {
      return {
        ...message,
        content: message.content.map((part) =>
          part.type === "tool-call" ? callWithoutMark(part) : part
        ),
      };
    }
    return message.role === "tool"
      ? {
          ...message,
          content: message.content.map((part) =>
            part.type === "tool-result" ? resultWithStub(part) : part
          ),
        }
      : message;
  };
};
