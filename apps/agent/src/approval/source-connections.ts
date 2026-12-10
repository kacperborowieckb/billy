import type { ModelMessage, ToolResultPart } from "ai";

import { callMcpToolResultSources } from "../mcp/call-mcp-tool-input.ts";
import { findMcpToolsResultSources } from "../mcp/find-mcp-tools-tool.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import { readPageResultSources } from "../page-read/read-page-tool.ts";
import { searchWebResultSources } from "../web-search/search-web-tool.ts";
import type { ResultSources } from "./result-sources.ts";

export interface ToolResultOfTurn {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: unknown;
  readonly output: unknown;
}

const toolOutputOf = (output: ToolResultPart["output"]) =>
  output.type === "json" || output.type === "text" ? output.value : output;

export const toolResultsOf = (
  messages: readonly ModelMessage[]
): readonly ToolResultOfTurn[] => {
  const inputsOfLatestCalls = new Map<string, unknown>();
  return messages.flatMap((message) => {
    if (message.role === "assistant" && typeof message.content !== "string") {
      for (const part of message.content) {
        if (part.type === "tool-call") {
          inputsOfLatestCalls.set(part.toolCallId, part.input);
        }
      }
    }
    return message.role === "tool"
      ? message.content.flatMap((part) =>
          part.type === "tool-result"
            ? [
                {
                  toolCallId: part.toolCallId,
                  toolName: part.toolName,
                  input: inputsOfLatestCalls.get(part.toolCallId),
                  output: toolOutputOf(part.output),
                },
              ]
            : []
        )
      : [];
  });
};

const declaredResultSources: ReadonlyMap<string, ResultSources> = new Map(
  [
    callMcpToolResultSources,
    findMcpToolsResultSources,
    searchWebResultSources,
    readPageResultSources,
  ].map((declared) => [declared.toolName, declared])
);

export const mergedSourceConnections = (
  lists: readonly (readonly string[])[]
): readonly string[] => [...new Set(lists.flat())].toSorted();

export const sourceConnectionsOfRows = (
  rows: readonly { readonly sourceConnections: readonly string[] }[]
) => mergedSourceConnections(rows.map((row) => row.sourceConnections));

export const sourceConnectionsOfResults = (
  results: readonly ToolResultOfTurn[]
) =>
  mergedSourceConnections(
    results
      .filter((result) => holdsUntrustedContent(result.output))
      .map(
        ({ toolName, input, output }) =>
          declaredResultSources.get(toolName)?.sourcesOf(input, output) ?? []
      )
  );
