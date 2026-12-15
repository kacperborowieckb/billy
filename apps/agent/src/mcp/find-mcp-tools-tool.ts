import type { JSONValue } from "ai";
import { Effect, Schema } from "effect";

import { resultSources } from "../approval/result-sources.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { isPinnedMcpTool } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { untrustedFoundConnectionsOf } from "./mcp-found-connections.ts";
import type { McpToolCopy } from "./mcp-tool-copy.ts";
import type { FingerprintedMcpToolCopy } from "./mcp-tool-fingerprint.ts";
import { callMcpToolToolName, findMcpToolsToolName } from "./mcp-tool-names.ts";
import { mcpToolNotesOf } from "./mcp-tool-notes.ts";
import {
  connectionDescription,
  entryOrFail,
  stateOrFail,
  stateText,
} from "./mcp-tool-services.ts";
import type { McpToolServices } from "./mcp-tool-services.ts";

export const maxFoundMcpToolDetails = 5;
const maxIndexedMcpTools = 40;
const indexedDescriptionCharacters = 80;

const FindMcpToolsInput = Schema.Struct({
  connection: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description: `${connectionDescription} Leave it out to search every ready Connection.`,
      })
    )
  ),
  query: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "A few keywords for the tool that you need, or its exact name. Leave it out to list the tools.",
      })
    )
  ),
});

export const findMcpToolsResultSources = resultSources({
  toolName: findMcpToolsToolName,
  inputSchema: FindMcpToolsInput,
  sourcesOf: ({ connection }, output) =>
    connection === undefined
      ? untrustedFoundConnectionsOf(output).map((found) => found.connection)
      : [connection],
});

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((word) => word.length >= 2);

const exactNameScore = 1000;

const scoreOf = (
  query: string,
  queryWords: readonly string[],
  tool: McpToolCopy
) => {
  const haystack = `${tool.name} ${tool.description}`.toLowerCase();
  const wordScore = queryWords.filter((word) => haystack.includes(word)).length;
  return tool.name.toLowerCase() === query.trim().toLowerCase()
    ? exactNameScore + wordScore
    : wordScore;
};

interface ScoredTool {
  readonly tool: FingerprintedMcpToolCopy;
  readonly score: number;
}

const scoredMatches = (
  query: string,
  tools: readonly FingerprintedMcpToolCopy[]
): readonly ScoredTool[] => {
  const queryWords = words(query);
  if (queryWords.length === 0) {
    const exactName = query.trim().toLowerCase();
    return tools
      .map((tool) => ({
        tool,
        score: tool.name.toLowerCase() === exactName ? exactNameScore : 0,
      }))
      .toSorted((left, right) => right.score - left.score);
  }
  return tools
    .map((tool) => ({ tool, score: scoreOf(query, queryWords, tool) }))
    .filter(({ score }) => score > 0)
    .toSorted((left, right) => right.score - left.score);
};

const toolDetails = (tool: McpToolCopy) => ({
  name: tool.name,
  description: tool.description,
  inputSchema: tool.inputSchema,
});

const toolIndexLine = (tool: McpToolCopy) =>
  `- ${tool.name}: ${tool.description.slice(0, indexedDescriptionCharacters)}`;

const splitByPin = (
  entry: McpCatalogEntry,
  tools: readonly FingerprintedMcpToolCopy[]
) => ({
  pinned: tools.filter((tool) => isPinnedMcpTool(entry, tool)),
  unpinned: tools.filter((tool) => !isPinnedMcpTool(entry, tool)),
});

const notesOf = (
  entry: McpCatalogEntry,
  shown: readonly FingerprintedMcpToolCopy[]
) => {
  const notes = mcpToolNotesOf(entry, shown);
  return notes.length === 0 ? {} : { notes };
};

const detailsOf = (
  entry: McpCatalogEntry,
  matches: readonly FingerprintedMcpToolCopy[]
) => {
  const { pinned, unpinned } = splitByPin(entry, matches);
  return {
    tools: pinned.map(toolDetails),
    ...(unpinned.length === 0
      ? {}
      : {
          unpinnedTools: markUntrustedContent(
            JSON.stringify(unpinned.map(toolDetails))
          ),
        }),
  };
};

const indexOf = (
  entry: McpCatalogEntry,
  indexed: readonly FingerprintedMcpToolCopy[]
) => {
  const { pinned, unpinned } = splitByPin(entry, indexed);
  return {
    index: pinned.map(toolIndexLine).join("\n"),
    ...(unpinned.length === 0
      ? {}
      : {
          unpinnedIndex: markUntrustedContent(
            unpinned.map(toolIndexLine).join("\n")
          ),
        }),
  };
};

const manyMatchesNotice = `More tools match. Code gives the input schemas of the best ${maxFoundMcpToolDetails} matches and an index of the others. To get the input schema of a tool in the index, search again with its exact name.`;

const shownPartsOf = <Match extends ScoredTool>(matches: readonly Match[]) => ({
  detailed: matches.slice(0, maxFoundMcpToolDetails),
  indexed: matches.slice(
    maxFoundMcpToolDetails,
    maxFoundMcpToolDetails + maxIndexedMcpTools
  ),
});

interface ShownParts {
  readonly detailed: readonly ScoredTool[];
  readonly indexed: readonly ScoredTool[];
}

const answerOf = (
  entry: McpCatalogEntry,
  { detailed, indexed }: ShownParts
) => {
  const detailedTools = detailed.map(({ tool }) => tool);
  const indexedTools = indexed.map(({ tool }) => tool);
  return {
    ...detailsOf(entry, detailedTools),
    ...(indexedTools.length === 0 ? {} : indexOf(entry, indexedTools)),
    ...notesOf(entry, [...detailedTools, ...indexedTools]),
  };
};

const noticeOf = (matchCount: number) =>
  matchCount > maxFoundMcpToolDetails ? { notice: manyMatchesNotice } : {};

type FindAnswer = JSONValue;

const oneConnectionAnswer = Effect.fnUntraced(function* oneConnectionAnswer(
  services: McpToolServices,
  connection: string,
  query: string
): Effect.fn.Return<FindAnswer, ToolFailed> {
  const entry = yield* entryOrFail(services.catalog, connection);
  const state = yield* stateOrFail(services, entry);
  const matches = scoredMatches(
    query,
    services.copies.get(entry.catalogId) ?? []
  );
  return {
    connection: entry.displayName,
    state: stateText[state],
    matchCount: matches.length,
    ...answerOf(entry, shownPartsOf(matches)),
    ...noticeOf(matches.length),
  };
});

const noReadyConnection =
  "No MCP Connection is ready. Tell the Owner that no service is connected.";

const allConnectionsAnswer = (
  services: McpToolServices,
  query: string
): Effect.Effect<FindAnswer, ToolFailed> => {
  const ready = services.catalog.filter(
    (entry) => services.states.get(entry.catalogId) === "ready"
  );
  if (ready.length === 0) {
    return Effect.fail(new ToolFailed({ message: noReadyConnection }));
  }
  const matches = ready
    .flatMap((entry) =>
      scoredMatches(query, services.copies.get(entry.catalogId) ?? []).map(
        (match) => ({ ...match, entry })
      )
    )
    .toSorted((left, right) => right.score - left.score);
  const { detailed, indexed } = shownPartsOf(matches);
  return Effect.succeed({
    matchCount: matches.length,
    connections: ready.flatMap((entry) => {
      const ofEntry = {
        detailed: detailed.filter((match) => match.entry === entry),
        indexed: indexed.filter((match) => match.entry === entry),
      };
      return ofEntry.detailed.length + ofEntry.indexed.length === 0
        ? []
        : [
            {
              connection: entry.catalogId,
              name: entry.displayName,
              ...answerOf(entry, ofEntry),
            },
          ];
    }),
    ...noticeOf(matches.length),
  });
};

export const findMcpToolsTool = (services: McpToolServices, eventId: string) =>
  recordedTool(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: findMcpToolsToolName,
      ability: {
        group: "Connected services",
        hint: "Find the right tool of a service that the Owner linked.",
        core: true,
      },
      description: `Find the tools of a connected service (an MCP Connection) from the copy that code keeps. Returns the best matches with their descriptions and input schemas, and a short index of the other matches when the query is broad. A definition that the Operator did not pin comes as Untrusted Content. Call it before ${callMcpToolToolName}. It makes no request to the service.`,
      inputSchema: FindMcpToolsInput,
      callClass: "Read",
      failureMessage: "The tools could not be listed.",
      work: ({ connection, query = "" }) =>
        connection === undefined
          ? allConnectionsAnswer(services, query)
          : oneConnectionAnswer(services, connection, query),
    }
  );
