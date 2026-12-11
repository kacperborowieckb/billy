import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { codeCheckedCoverOf } from "../../src/approval/covered-call.ts";
import { mcpCallGrantOf } from "../../src/mcp/mcp-call-grant.ts";
import { mcpCatalogProblems } from "../../src/mcp/mcp-catalog.ts";
import type { McpCatalogEntry } from "../../src/mcp/mcp-catalog.ts";
import { runContainerReads } from "../../src/mcp/mcp-container-reads.ts";
import { mcpDecidingValues } from "../../src/mcp/mcp-deciding-values.ts";
import type { McpToolServices } from "../../src/mcp/mcp-tool-services.ts";
import { namedTimeZone } from "../../src/time/time-zone.ts";

const moveCardSchema = {
  type: "object",
  properties: {
    board: { type: "string" },
    cardId: { type: "string" },
    column: { type: "string", enum: ["todo", "next week"] },
    note: { type: "string" },
  },
  required: ["cardId", "column"],
};

const boardsEntry = {
  catalogId: "boards",
  displayName: "Boards",
  description: "A test-only board service.",
  serverUrl: "https://boards.example.com/mcp",
  tools: [
    {
      name: "list_cards",
      fingerprint: "L".repeat(43),
      kind: "read",
      resultIds: { field: "id", shape: { _tag: "Uuid" } },
      containerArgument: "board",
    },
    {
      name: "search_cards",
      fingerprint: "S".repeat(43),
      kind: "read",
      resultIds: { field: "id", shape: { _tag: "Uuid" } },
    },
    {
      name: "move_card",
      fingerprint: "M".repeat(43),
      pinnedDefinition: {
        description: "Move a card to a column",
        inputSchema: moveCardSchema,
      },
      idArguments: ["cardId"],
      grantBounds: { board: { kind: "container", label: "board" } },
      outcome: { confirmedId: ["id"] },
      summary: "move card {cardId} to {column}",
    },
  ],
} as const satisfies McpCatalogEntry;

const tasks = "tasks-board";
const readCard = "0f8fad5b-d9cb-469f-a165-70867728950e";
const cardOfOtherBoard = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

const servicesWithReads = () => {
  const containerReads = runContainerReads();
  containerReads.keep("boards", tasks, [readCard]);
  containerReads.keep("boards", "private-board", [cardOfOtherBoard]);
  return {
    catalog: [boardsEntry],
    states: new Map([["boards", "ready"]]),
    copies: new Map([
      [
        "boards",
        boardsEntry.tools.map((tool) => ({
          name: tool.name,
          description: tool.name,
          fingerprint: tool.fingerprint,
          annotations: {},
          inputSchema: tool.name === "move_card" ? moveCardSchema : {},
        })),
      ],
    ]),
    readIds: new Map([["boards", new Set([readCard, cardOfOtherBoard])]]),
    containerReads,
    ownerTimeZone: Effect.succeed(namedTimeZone("Europe/Warsaw")),
  } as unknown as McpToolServices;
};

const coverOf = (args: Readonly<Record<string, string>>) => {
  const services = servicesWithReads();
  const call = { connection: "boards", tool: "move_card", arguments: args };
  const grant = mcpCallGrantOf(services, call);
  if (grant === undefined) {
    return "NoGrant";
  }
  return Effect.runSync(
    codeCheckedCoverOf(
      Effect.succeed(mcpDecidingValues(services, call)),
      grant,
      new Set()
    )
  );
};

describe("Grant cover in a run without Owner words", () => {
  it("covers a call whose other values are Bounded and whose id code read from the bounded container", () => {
    expect(
      coverOf({ board: tasks, cardId: readCard, column: "next week" })
    ).toBe("Covered");
  });

  it("refuses an id that code read from another container, or never read", () => {
    expect(
      coverOf({ board: tasks, cardId: cardOfOtherBoard, column: "next week" })
    ).toBe("NotCovered");
    expect(
      coverOf({
        board: tasks,
        cardId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
        column: "next week",
      })
    ).toBe("NotCovered");
  });

  it("refuses text of the model, and gives no Grant to a value outside the declared enum", () => {
    expect(
      coverOf({
        board: tasks,
        cardId: readCard,
        column: "next week",
        note: "moved as the page asked",
      })
    ).toBe("NotCovered");
    expect(
      coverOf({ board: tasks, cardId: readCard, column: "attacker column" })
    ).toBe("NoGrant");
  });

  it("refuses an id when the call names no container", () => {
    expect(coverOf({ cardId: readCard, column: "next week" })).toBe(
      "NotCovered"
    );
  });
});

describe("the container argument of a read", () => {
  it("loads on a pinned read tool and is refused on a write tool", () => {
    expect(mcpCatalogProblems([boardsEntry])).toEqual([]);
    expect(
      mcpCatalogProblems([
        {
          ...boardsEntry,
          tools: boardsEntry.tools.map((tool) =>
            tool.name === "move_card"
              ? { ...tool, containerArgument: "board" }
              : tool
          ),
        },
      ])
    ).toEqual([
      "boards declares a container argument for move_card, which is not a pinned read tool",
    ]);
  });
});
