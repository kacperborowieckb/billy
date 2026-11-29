import type { ModelMessage, ToolResultPart } from "ai";
import { Option, Schema } from "effect";

import type { ModelToolCall } from "../model-gateway/model-step.ts";
import { searchWebToolName } from "./web-search-names.ts";
import { withoutQueriesOfSummaries } from "./web-search-summary.ts";

export const removedFromTrace = "[removed from the Trace]";

const decodeLimit = Schema.decodeUnknownOption(
  Schema.Struct({ limit: Schema.Int })
);

const decodeFoundResults = Schema.decodeUnknownOption(
  Schema.Struct({
    provider: Schema.String,
    results: Schema.Array(Schema.Unknown),
  })
);

const decodeJson = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Unknown)
);

const invalidInputOpening = `Invalid input for tool ${searchWebToolName}`;

const tracedInputOf = (input: unknown) => ({
  query: removedFromTrace,
  ...Option.getOrUndefined(decodeLimit(input)),
});

const tracedResultsOf = (value: unknown) =>
  Option.match(decodeFoundResults(value), {
    onNone: () => removedFromTrace,
    onSome: ({ provider, results }) => ({
      provider,
      resultCount: results.length,
    }),
  });

const tracedTextOf = (text: string) =>
  text.includes(invalidInputOpening)
    ? `${invalidInputOpening}: ${removedFromTrace}`
    : text;

const tracedOutputTextOf = (output: string) =>
  Option.match(decodeJson(output), {
    onNone: () => tracedTextOf(output),
    onSome: (value) => JSON.stringify(tracedResultsOf(value)),
  });

export const tracedToolCallOf = (call: ModelToolCall): ModelToolCall =>
  call.name === searchWebToolName
    ? {
        ...call,
        input: JSON.stringify(
          tracedInputOf(Option.getOrUndefined(decodeJson(call.input)))
        ),
        output: tracedOutputTextOf(call.output),
      }
    : call;

const tracedResultOutputOf = (
  output: ToolResultPart["output"]
): ToolResultPart["output"] => {
  switch (output.type) {
    case "json": {
      return { type: "json", value: tracedResultsOf(output.value) };
    }
    case "text":
    case "error-text": {
      return { type: output.type, value: tracedTextOf(output.value) };
    }
    default: {
      return { type: "text", value: removedFromTrace };
    }
  }
};

const withoutSummaryQueries = (text: string) =>
  withoutQueriesOfSummaries(text, removedFromTrace);

export const tracedMessageOf = (message: ModelMessage): ModelMessage => {
  if (message.role === "user") {
    return {
      ...message,
      content:
        typeof message.content === "string"
          ? withoutSummaryQueries(message.content)
          : message.content.map((part) =>
              part.type === "text"
                ? { ...part, text: withoutSummaryQueries(part.text) }
                : part
            ),
    };
  }
  if (message.role === "assistant" && typeof message.content !== "string") {
    return {
      ...message,
      content: message.content.map((part) =>
        part.type === "tool-call" && part.toolName === searchWebToolName
          ? { ...part, input: tracedInputOf(part.input) }
          : part
      ),
    };
  }
  if (message.role === "tool") {
    return {
      ...message,
      content: message.content.map((part) =>
        part.type === "tool-result" && part.toolName === searchWebToolName
          ? { ...part, output: tracedResultOutputOf(part.output) }
          : part
      ),
    };
  }
  return message;
};
