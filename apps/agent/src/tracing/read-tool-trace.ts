import type { JSONValue, ModelMessage, ToolResultPart } from "ai";
import { Option, Schema } from "effect";

import type { ModelToolCall } from "../model-gateway/model-step.ts";

export const removedFromTrace = "[removed from the Trace]";

export interface ReadToolTrace {
  readonly toolName: string;
  readonly inputOf: (input: unknown) => JSONValue;
  readonly resultOf: (value: unknown) => JSONValue;
  readonly withoutSummaryContent: (text: string) => string;
}

const decodeJson = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Unknown)
);

const traceNamed = (traces: readonly ReadToolTrace[], toolName: string) =>
  traces.find((trace) => trace.toolName === toolName);

const tracedTextOf = ({ toolName }: ReadToolTrace, text: string) => {
  const invalidInputOpening = `Invalid input for tool ${toolName}`;
  return text.includes(invalidInputOpening)
    ? `${invalidInputOpening}: ${removedFromTrace}`
    : text;
};

const tracedOutputTextOf = (trace: ReadToolTrace, output: string) =>
  Option.match(decodeJson(output), {
    onNone: () => tracedTextOf(trace, output),
    onSome: (value) => JSON.stringify(trace.resultOf(value)),
  });

export const tracedToolCallWith =
  (traces: readonly ReadToolTrace[]) =>
  (call: ModelToolCall): ModelToolCall => {
    const trace = traceNamed(traces, call.name);
    return trace === undefined
      ? call
      : {
          ...call,
          input: JSON.stringify(
            trace.inputOf(Option.getOrUndefined(decodeJson(call.input)))
          ),
          output: tracedOutputTextOf(trace, call.output),
        };
  };

export const tracedInputWith =
  (traces: readonly ReadToolTrace[]) => (toolName: string, input: unknown) =>
    traceNamed(traces, toolName)?.inputOf(input) ?? input;

const tracedResultOutputOf = (
  trace: ReadToolTrace,
  output: ToolResultPart["output"]
): ToolResultPart["output"] => {
  switch (output.type) {
    case "json": {
      return { type: "json", value: trace.resultOf(output.value) };
    }
    case "text":
    case "error-text": {
      return { type: output.type, value: tracedTextOf(trace, output.value) };
    }
    default: {
      return { type: "text", value: removedFromTrace };
    }
  }
};

const withoutSummaryContentOf =
  (traces: readonly ReadToolTrace[]) => (text: string) => {
    let traced = text;
    for (const trace of traces) {
      traced = trace.withoutSummaryContent(traced);
    }
    return traced;
  };

export const tracedMessageWith = (traces: readonly ReadToolTrace[]) => {
  const withoutSummaryContent = withoutSummaryContentOf(traces);
  return (message: ModelMessage): ModelMessage => {
    if (message.role === "user") {
      return {
        ...message,
        content:
          typeof message.content === "string"
            ? withoutSummaryContent(message.content)
            : message.content.map((part) =>
                part.type === "text"
                  ? { ...part, text: withoutSummaryContent(part.text) }
                  : part
              ),
      };
    }
    if (message.role === "assistant" && typeof message.content !== "string") {
      return {
        ...message,
        content: message.content.map((part) => {
          const trace =
            part.type === "tool-call"
              ? traceNamed(traces, part.toolName)
              : undefined;
          return part.type === "tool-call" && trace !== undefined
            ? { ...part, input: trace.inputOf(part.input) }
            : part;
        }),
      };
    }
    if (message.role === "tool") {
      return {
        ...message,
        content: message.content.map((part) => {
          const trace =
            part.type === "tool-result"
              ? traceNamed(traces, part.toolName)
              : undefined;
          return part.type === "tool-result" && trace !== undefined
            ? { ...part, output: tracedResultOutputOf(trace, part.output) }
            : part;
        }),
      };
    }
    return message;
  };
};
