import { Effect, Schema } from "effect";

import { markUntrustedContent } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { isPinnedMcpTool } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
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
  connection: Schema.String.pipe(
    Schema.annotate({ description: connectionDescription })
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

const matchingTools = (
  query: string,
  tools: readonly FingerprintedMcpToolCopy[]
) => {
  const queryWords = words(query);
  if (queryWords.length === 0) {
    const exactName = query.trim().toLowerCase();
    return tools.toSorted(
      (left, right) =>
        Number(right.name.toLowerCase() === exactName) -
        Number(left.name.toLowerCase() === exactName)
    );
  }
  return tools
    .map((tool) => ({ tool, score: scoreOf(query, queryWords, tool) }))
    .filter(({ score }) => score > 0)
    .toSorted((left, right) => right.score - left.score)
    .map(({ tool }) => tool);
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
    notice: `More tools match. Code gives the input schemas of the best ${maxFoundMcpToolDetails} matches and an index of the others. To get the input schema of a tool in the index, search again with its exact name.`,
  };
};

export const findMcpToolsTool = (services: McpToolServices, eventId: string) =>
  recordedTool(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: findMcpToolsToolName,
      description: `Find the tools of a connected service (an MCP Connection) from the copy that code keeps. Returns the best matches with their descriptions and input schemas, and a short index of the other matches when the query is broad. A definition that the Operator did not pin comes as Untrusted Content. Call it before ${callMcpToolToolName}. It makes no request to the service.`,
      inputSchema: FindMcpToolsInput,
      riskClass: "read",
      failureMessage: "The tools could not be listed.",
      work: ({ connection, query = "" }) =>
        Effect.gen(function* findEffect() {
          const entry = yield* entryOrFail(services.catalog, connection);
          const state = yield* stateOrFail(services, entry);
          const matches = matchingTools(
            query,
            services.copies.get(entry.catalogId) ?? []
          );
          const header = {
            connection: entry.displayName,
            state: stateText[state],
            matchCount: matches.length,
          };
          const detailed = matches.slice(0, maxFoundMcpToolDetails);
          const indexed = matches.slice(
            maxFoundMcpToolDetails,
            maxFoundMcpToolDetails + maxIndexedMcpTools
          );
          return {
            ...header,
            ...detailsOf(entry, detailed),
            ...(indexed.length === 0 ? {} : indexOf(entry, indexed)),
            ...notesOf(entry, [...detailed, ...indexed]),
          };
        }),
    }
  );
