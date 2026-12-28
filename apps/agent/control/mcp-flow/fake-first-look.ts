import { firstLookRequest } from "../../src/first-look/first-look-text.ts";
import {
  apiKeyTestMcpCatalogEntry,
  clientTestMcpCatalogEntry,
} from "../../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../../src/mcp/mcp-tool-names.ts";
import { calendarCatalogEntry } from "./calendar-profile-entry.ts";
import { gmailCatalogEntry } from "./gmail-profile-entry.ts";
import { notionCatalogEntry } from "./notion-profile-entry.ts";

export const fakeFirstLookReport = "One thing matters in it: ";

const shownResultCharacters = 400;

const reads = [
  { entry: gmailCatalogEntry, tool: "search_threads", input: {} },
  { entry: calendarCatalogEntry, tool: "list_events", input: {} },
  { entry: notionCatalogEntry, tool: "notion-search", input: { query: "" } },
  {
    entry: clientTestMcpCatalogEntry(""),
    tool: "search",
    input: { query: "pages" },
  },
  {
    entry: apiKeyTestMcpCatalogEntry(""),
    tool: "search",
    input: { query: "pages" },
  },
].map(({ entry, ...read }) => ({
  ...read,
  connection: entry.catalogId,
  request: firstLookRequest([entry.displayName]),
}));

export const fakeFirstLookMessage = (
  request: string,
  toolResult: string | undefined
) => {
  const read = reads.find((known) => known.request === request);
  if (read === undefined) {
    return;
  }
  if (toolResult !== undefined) {
    return {
      role: "assistant",
      content: `${fakeFirstLookReport}${toolResult.slice(0, shownResultCharacters)}`,
    };
  }
  const { connection, tool, input } = read;
  return {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id: "first-look-read",
        type: "function",
        function: {
          name: callMcpToolToolName,
          arguments: JSON.stringify({ connection, tool, arguments: input }),
        },
      },
    ],
  };
};
