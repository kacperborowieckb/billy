import type { ModelMessage, ToolResultPart } from "ai";

import { billyPagesResultSources } from "../billy-page/billy-pages-result-sources.ts";
import { browserTaskResultSources } from "../browser-task/browser-task-tool.ts";
import { readFileResultSources } from "../file/web-job-text.ts";
import { callMcpToolResultSources } from "../mcp/call-mcp-tool-input.ts";
import { findMcpToolsResultSources } from "../mcp/find-mcp-tools-tool.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import { readPageResultSources } from "../page-read/read-page-tool.ts";
import { callKeyOf } from "../run-tools/call-names.ts";
import { searchWebResultSources } from "../web-search/search-web-tool.ts";
import { workLogResultSources } from "../work-log/work-log-result-sources.ts";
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
    readFileResultSources,
    browserTaskResultSources,
    billyPagesResultSources,
    ...workLogResultSources,
  ].map((declared) => [declared.callKey, declared])
);

export const mergedSourceConnections = (
  lists: readonly (readonly string[])[]
): readonly string[] => [...new Set(lists.flat())].toSorted();

export const sourceConnectionsOfRows = (
  rows: readonly { readonly sourceConnections: readonly string[] }[]
) => mergedSourceConnections(rows.map((row) => row.sourceConnections));

const ofUntrustedResults =
  (
    of: (declared: ResultSources, result: ToolResultOfTurn) => readonly string[]
  ) =>
  (results: readonly ToolResultOfTurn[]) =>
    mergedSourceConnections(
      results.flatMap((result) => {
        const declared = declaredResultSources.get(callKeyOf(result));
        return declared !== undefined && holdsUntrustedContent(result.output)
          ? [of(declared, result)]
          : [];
      })
    );

export const sourceConnectionsOfResults = ofUntrustedResults(
  ({ sourcesOf }, { input, output }) => sourcesOf(input, output)
);

export const ownAccountsOfResults = ofUntrustedResults(
  ({ ownAccountsOf }, { input, output }) => ownAccountsOf(input, output)
);
