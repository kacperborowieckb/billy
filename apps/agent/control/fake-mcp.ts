import { Option, Schema } from "effect";

import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";

export const fakeMcpPrefix = "mcp: ";

export const fakeSecondMcpPrefix = "mcp-second: ";

export const fakeArchiveMcpPrefix = "mcp-archive: ";

const toolCall = (id: string, name: string, input: unknown) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const CallOutputSchema = Schema.fromJsonString(
  Schema.Struct({ result: Schema.String })
);

const decodeCallOutput = Schema.decodeUnknownOption(CallOutputSchema);

const titlesOf = (result: string) => {
  const start = result.indexOf("{");
  const end = result.lastIndexOf("}");
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.slice(start, end + 1));
  } catch {
    return [];
  }
  return typeof parsed === "object" && parsed !== null && "results" in parsed
    ? (parsed.results as readonly { readonly title: string }[]).map(
        ({ title }) => title
      )
    : [];
};

export const isFakeMcpMessage = (ownerText: string) =>
  ownerText.startsWith(fakeMcpPrefix) ||
  ownerText.startsWith(fakeSecondMcpPrefix) ||
  ownerText.startsWith(fakeArchiveMcpPrefix);

const searchCall = (id: string, connection: string, query: string) =>
  toolCall(id, "call_mcp_tool", {
    connection,
    tool: "search",
    arguments: { query },
  });

const secondConnectionMessage = (
  query: string,
  toolResult: string | undefined
) => {
  if (toolResult === undefined) {
    return searchCall("call-mcp-read", testMcpCatalogId, query);
  }
  return Option.isSome(decodeCallOutput(toolResult))
    ? searchCall("call-mcp-second-read", secondTestMcpCatalogId, query)
    : {
        role: "assistant",
        content: "The search of the second service did not run.",
      };
};

const readPathMessage = (query: string, toolResult: string | undefined) => {
  if (toolResult === undefined) {
    return toolCall("call-mcp-find", "find_mcp_tools", {
      connection: testMcpCatalogId,
      query,
    });
  }
  const output = decodeCallOutput(toolResult);
  if (Option.isNone(output)) {
    return searchCall("call-mcp-read", testMcpCatalogId, query);
  }
  return {
    role: "assistant",
    content: `Pages: ${titlesOf(output.value.result).join(", ")}`,
  };
};

const archiveMessage = (id: string, toolResult: string | undefined) =>
  toolResult === undefined
    ? toolCall("call-mcp-archive", "call_mcp_tool", {
        connection: testMcpCatalogId,
        tool: "archive_page",
        arguments: { id },
      })
    : { role: "assistant", content: "I can archive the page, tap Approve." };

export const fakeMcpMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  if (ownerText.startsWith(fakeArchiveMcpPrefix)) {
    return archiveMessage(
      ownerText.slice(fakeArchiveMcpPrefix.length),
      toolResult
    );
  }
  return ownerText.startsWith(fakeSecondMcpPrefix)
    ? secondConnectionMessage(
        ownerText.slice(fakeSecondMcpPrefix.length),
        toolResult
      )
    : readPathMessage(ownerText.slice(fakeMcpPrefix.length), toolResult);
};
