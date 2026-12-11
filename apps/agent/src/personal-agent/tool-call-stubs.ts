import type { ToolCallPart, ToolResultPart } from "ai";
import { Effect, Option, Schema } from "effect";

import { McpCallOutputSchema } from "../mcp/mcp-call-output.ts";
import type { McpCallOutput } from "../mcp/mcp-call-output.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "../mcp/mcp-catalog.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import { foundConnectionsOf } from "../mcp/mcp-found-connections.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import { removedInputStub } from "../model-gateway/stored-input.ts";
import { trustLevelOfContent } from "../notes/note.ts";
import { muteProactiveMessageToolName } from "../proactive/proactive-tool-names.ts";
import { sha256Hex } from "../sha256-hex.ts";
import {
  fileIdsOf,
  noteIdsOf,
  storedToolNameOf,
  toolCallStatusOf,
} from "./tool-steps.ts";
import type { ToolOutput } from "./tool-steps.ts";

export { removedInputStub };

const toolsWithStubbedResult: ReadonlySet<string> = new Set([
  muteProactiveMessageToolName,
]);

export interface StubSource {
  readonly turnEventId: string;
  readonly mcpCatalog: McpCatalog;
}

interface StubbedCall {
  readonly call: Pick<ToolCallPart, "toolName" | "input">;
  readonly output: ToolOutput | undefined;
}

const McpTargetSchema = Schema.Struct({
  connection: Schema.String,
  tool: Schema.optionalKey(Schema.String),
});

const decodeMcpTarget = Schema.decodeUnknownOption(McpTargetSchema);
const decodeMcpCallOutput = Schema.decodeUnknownOption(McpCallOutputSchema);
const decodeMatchCount = Schema.decodeUnknownOption(
  Schema.Struct({ matchCount: Schema.Int })
);

const jsonValueOf = (output: ToolOutput | undefined) =>
  output?.type === "json" ? output.value : undefined;

const mcpToolNames: ReadonlySet<string> = new Set([
  callMcpToolToolName,
  findMcpToolsToolName,
]);

const mcpTargetText = (input: unknown, catalog: McpCatalog) =>
  decodeMcpTarget(input).pipe(
    Option.flatMap(({ connection, tool }) => {
      const entry = mcpEntryOf(catalog, connection);
      if (entry === undefined) {
        return Option.none<string>();
      }
      if (tool === undefined) {
        return Option.some(`connection ${entry.catalogId}`);
      }
      const listed = mcpCatalogToolOf(entry, tool);
      return Option.some(
        `connection ${entry.catalogId}, ${listed === undefined ? "a tool that the catalog does not list" : `tool ${listed.name}`}`
      );
    })
  );

const foundConnectionsText = (
  output: ToolOutput | undefined,
  catalog: McpCatalog
) => {
  const ids = foundConnectionsOf(jsonValueOf(output))
    .map(({ connection }) => mcpEntryOf(catalog, connection)?.catalogId)
    .filter((id) => id !== undefined);
  return ids.length === 0
    ? Option.none<string>()
    : Option.some(`connections ${ids.join(", ")}`);
};

const subjectOf = ({ call, output }: StubbedCall, catalog: McpCatalog) => {
  const name = storedToolNameOf(call.toolName);
  if (!mcpToolNames.has(call.toolName)) {
    return name;
  }
  return mcpTargetText(call.input, catalog).pipe(
    Option.orElse(() =>
      call.toolName === findMcpToolsToolName
        ? foundConnectionsText(output, catalog)
        : Option.none()
    ),
    Option.map((target) => `${name} on ${target}`),
    Option.getOrElse(() => name)
  );
};

const mcpStatusTexts: Readonly<Record<McpCallOutput["status"], string>> = {
  done: "done",
  failed: "failed",
  timed_out: "timed out",
  asks_owner: "waits for the Owner's answer to the service",
  queued: "waits in the Outbox",
};

const statusOf = (output: ToolOutput | undefined) =>
  decodeMcpCallOutput(jsonValueOf(output)).pipe(
    Option.map(({ status }) => mcpStatusTexts[status]),
    Option.getOrElse(() => toolCallStatusOf(output))
  );

const failedStatuses: ReadonlySet<string> = new Set([
  "failed",
  "timed out",
  "no result",
]);

const counted = (count: number, one: string) =>
  ` ${count} ${count === 1 ? one : `${one}s`}.`;

const mcpResultText = ({
  resultCount,
  resultIds,
  omittedIds,
}: McpCallOutput) => {
  const countText =
    resultCount === undefined ? "" : counted(resultCount, "result");
  const idsText =
    resultIds === undefined || resultIds.length === 0
      ? ""
      : ` Ids: ${resultIds.map(({ position, id }) => `${position}: ${id}`).join(", ")}.`;
  const omittedText =
    omittedIds === undefined ? "" : ` ${omittedIds} more ids not kept.`;
  return `${countText}${idsText}${omittedText}`;
};

const idsText = (label: string, ids: readonly string[]) =>
  ids.length === 0 ? "" : ` ${label} ids: ${ids.join(", ")}.`;

const recordIdsText = (output: ToolOutput | undefined) =>
  `${idsText("Note", noteIdsOf(output))}${idsText("File", fileIdsOf(output))}`;

const factsOf = ({ call, output }: StubbedCall) => {
  const value = jsonValueOf(output);
  if (call.toolName === callMcpToolToolName) {
    return decodeMcpCallOutput(value).pipe(
      Option.map(mcpResultText),
      Option.getOrElse(() => "")
    );
  }
  if (call.toolName === findMcpToolsToolName) {
    return decodeMatchCount(value).pipe(
      Option.map(({ matchCount }) => counted(matchCount, "matching tool")),
      Option.getOrElse(() => "")
    );
  }
  return recordIdsText(output);
};

export const isKeptInFull = (
  { toolName }: Pick<ToolCallPart, "toolName">,
  output: ToolOutput | undefined,
  maxCharacters: number
) =>
  !toolsWithStubbedResult.has(toolName) &&
  output !== undefined &&
  (output.type === "json" || output.type === "text") &&
  statusOf(output) === "done" &&
  trustLevelOfContent(output) === "owner" &&
  JSON.stringify(output).length <= maxCharacters;

interface ResultStub extends StubbedCall {
  readonly removed: string;
  readonly source: StubSource;
}

export const resultStubOf = ({
  removed,
  call,
  output,
  source,
}: ResultStub): ToolResultPart["output"] => {
  const status = statusOf(output);
  return {
    type: failedStatuses.has(status) ? "error-text" : "text",
    value: `[${removed} removed from the history. ${subjectOf({ call, output }, source.mcpCatalog)}: ${status}.${factsOf({ call, output })} Full record: Trace of Turn ${source.turnEventId}. When you need the data, call a tool that reads it yourself, and do not ask the Owner for data that a tool can read. Never repeat a change because of this note]`,
  };
};

export const storedCallIdOf = (turnEventId: string, toolCallId: string) =>
  sha256Hex(`${turnEventId}\n${toolCallId}`).pipe(
    Effect.map((hash) => `call_${hash.slice(0, 24)}`)
  );
