import type { ModelMessage } from "ai";

import { mcpConnectionOfCall } from "../mcp/mcp-connection-of-call.ts";
import { holdsUntrustedContent } from "../notes/note.ts";

export interface ToolResultOfTurn {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: unknown;
  readonly output: unknown;
}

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
                  output: part.output,
                },
              ]
            : []
        )
      : [];
  });
};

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
      .map(({ toolName, input, output }) =>
        mcpConnectionOfCall(toolName, input, output)
      )
  );
