import type { JSONValue, ModelMessage } from "ai";
import { describe, expect, it } from "vitest";

import { turnTrustGiven } from "../../src/approval/turn-trust.ts";
import type { TurnTrustSource } from "../../src/approval/turn-trust.ts";
import { billyPagesToolName } from "../../src/billy-page/billy-page-values.ts";
import { runScriptToolName } from "../../src/code-mode/script-api.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../../src/mcp/mcp-tool-names.ts";
import { markUntrustedContent } from "../../src/notes/note.ts";
import { pageDestinationOf } from "../../src/page-read/page-read-names.ts";
import {
  searchWebToolName,
  webSearchDestination,
} from "../../src/web-search/web-search-names.ts";

const ownerRequest: TurnTrustSource = {
  trustLevel: "owner",
  historyTrustLevel: "owner",
  requestSourceConnections: [],
  inputs: [{ role: "user", content: "What is my day like?" }],
  turnContext: "",
};

const callAndResult = (
  toolName: string,
  input: unknown,
  output: JSONValue
): ModelMessage[] => {
  const toolCallId = `call-${toolName}`;
  return [
    {
      role: "assistant",
      content: [{ type: "tool-call", toolCallId, toolName, input }],
    },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId,
          toolName,
          output: { type: "json", value: output },
        },
      ],
    },
  ];
};

const outsideText = markUntrustedContent("Dentist at 9.");

const readOf = (connection: string, mark: Record<string, true> = {}) =>
  callAndResult(
    callMcpToolToolName,
    { connection, tool: "search", arguments: {} },
    { status: "done", connection, tool: "search", result: outsideText, ...mark }
  );

const webSearch = callAndResult(
  searchWebToolName,
  { query: "ferry times" },
  { results: outsideText }
);

const refusedPageOf = (connection: string) =>
  callAndResult(
    billyPagesToolName,
    {
      op: "make",
      sources: [
        { kind: "query", name: "runs" },
        { kind: "service", name: "week", read: { connection, tool: "search" } },
      ],
    },
    { error: `Source week: the Script threw ${outsideText}` }
  );

const readsAfter = (
  earlierMessagesOfTurn: readonly ModelMessage[],
  source: Partial<TurnTrustSource> = {}
) => {
  const trust = turnTrustGiven(
    { ...ownerRequest, ...source },
    earlierMessagesOfTurn
  );
  return {
    sources: trust.sourceConnections(),
    ownAccounts: trust.ownAccountsRead(),
  };
};

describe("The own accounts that a run read, after a reset", () => {
  it("come from the results of the run, and a read marked as an own account read or a bounded read adds no source", () => {
    expect(
      readsAfter([
        ...webSearch,
        ...readOf(testMcpCatalogId, { boundedRead: true }),
        ...readOf(secondTestMcpCatalogId, { ownAccountRead: true }),
      ])
    ).toEqual({
      sources: [webSearchDestination],
      ownAccounts: [secondTestMcpCatalogId, testMcpCatalogId].toSorted(),
    });
  });

  it("hold the service that a refused page read, because the refusal can quote its text", () => {
    expect(
      readsAfter([...webSearch, ...refusedPageOf(testMcpCatalogId)]).ownAccounts
    ).toEqual([testMcpCatalogId]);
  });

  it("close the web when a Script read outside text, because its result does not name what it read", () => {
    expect(
      readsAfter([
        ...webSearch,
        ...callAndResult(
          runScriptToolName,
          { sources: {}, script: "" },
          { values: outsideText }
        ),
      ])
    ).toEqual({ sources: [], ownAccounts: [] });
  });

  it("hold the account that woke the run, and no page or Web Search", () => {
    const situationSources = [
      testMcpCatalogId,
      webSearchDestination,
      pageDestinationOf("example.com"),
    ];

    expect(readsAfter([], { situationSources }).ownAccounts).toEqual([
      testMcpCatalogId,
    ]);
  });

  it("stay after File text, which takes away every source", () => {
    expect(
      readsAfter(readOf(testMcpCatalogId), { gotUntrustedFileText: true })
    ).toEqual({ sources: [], ownAccounts: [testMcpCatalogId] });
  });

  it("do not come from an earlier Turn of the Conversation", () => {
    expect(
      readsAfter([], {
        historyTrustLevel: "untrusted",
        requestSourceConnections: [testMcpCatalogId],
      })
    ).toEqual({ sources: [testMcpCatalogId], ownAccounts: [] });
  });
});
