import { Effect } from "effect";
import type { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { notionCatalogEntry } from "../../control/mcp-flow/notion-profile-entry.ts";
import { codeCheckedCoverOf } from "../../src/approval/covered-call.ts";
import type { GrantBounds } from "../../src/approval/grant-bound.ts";
import { mcpCallGrantOf } from "../../src/mcp/mcp-call-grant.ts";
import { runContainerReads } from "../../src/mcp/mcp-container-reads.ts";
import { mcpDecidingValues } from "../../src/mcp/mcp-deciding-values.ts";
import { mcpEarlierStateKeyOf } from "../../src/mcp/mcp-earlier-read.ts";
import { requestedGrantOf } from "../../src/mcp/mcp-grant-request.ts";
import type { McpToolServices } from "../../src/mcp/mcp-tool-services.ts";
import { namedTimeZone } from "../../src/time/time-zone.ts";

const tasksId = "69a117760c3b4f2e9d6a5b1c2e3f4a5b";
const otherDatabaseId = "0d4f3c2b1a0948e7b6c5d4e3f2a1b0c9";
const pageInTasks = "3f20509d-d76d-81a9-8a48-ebb7c86a786e";
const pageNotRead = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

const containerOf = (id: string): GrantBounds => [
  { _tag: "Container", argument: "parent", label: "parent", id },
];

const pageContainerOf = (id: string): GrantBounds => [
  { _tag: "Container", argument: "page_id", label: "parent", id },
];

const annotationsOf = (tool: string) =>
  tool === "notion-fetch" || tool === "notion-search"
    ? { readOnlyHint: true }
    : { readOnlyHint: false, destructiveHint: false };

interface NotionCall {
  readonly tool: string;
  readonly arguments: Readonly<Record<string, Schema.Json>>;
}

const servicesFor = (call: NotionCall, parentOfPage: string | undefined) => {
  const containerReads = runContainerReads();
  containerReads.keep("notion", `collection://${tasksId}`, [pageInTasks]);
  const earlierStates = new Map(
    parentOfPage === undefined
      ? []
      : [
          [
            mcpEarlierStateKeyOf({ connection: "notion", ...call }),
            { values: { Status: "Todo" }, parent: parentOfPage },
          ],
        ]
  );
  return {
    catalog: [notionCatalogEntry],
    states: new Map([["notion", "ready"]]),
    copies: new Map([
      [
        "notion",
        notionCatalogEntry.tools.flatMap((tool) =>
          tool.fingerprint === undefined
            ? []
            : [
                {
                  name: tool.name,
                  description: tool.pinnedDefinition?.description ?? tool.name,
                  fingerprint: tool.fingerprint,
                  annotations: annotationsOf(tool.name),
                  inputSchema: tool.pinnedDefinition?.inputSchema ?? {},
                },
              ]
        ),
      ],
    ]),
    readIds: new Map([["notion", new Set([pageInTasks])]]),
    containerReads,
    earlierStates,
    ownerTimeZone: Effect.succeed(namedTimeZone("Europe/Warsaw")),
  } as unknown as McpToolServices;
};

const contentArguments = new Set(["arguments.pages", "arguments.properties"]);

const grantCheckOf = (call: NotionCall, parentOfPage?: string) => {
  const services = servicesFor(call, parentOfPage);
  const input = { connection: "notion", ...call };
  const grant = mcpCallGrantOf(services, input);
  if (grant === undefined) {
    return;
  }
  const deciding = mcpDecidingValues(services, input);
  return {
    isCoveredBy: (bounds: GrantBounds) =>
      Effect.runSync(grant.isCoveredBy(bounds)),
    cover: Effect.runSync(codeCheckedCoverOf(Effect.succeed(deciding), grant)),
    coverWhenContentIsHeld: Effect.runSync(
      codeCheckedCoverOf(
        Effect.succeed(
          deciding.filter(({ argument }) => !contentArguments.has(argument))
        ),
        grant
      )
    ),
  };
};

const createIn = (parent: Schema.Json): NotionCall => ({
  tool: "notion-create-pages",
  arguments: { parent, pages: [{ properties: { title: "Flat B" } }] },
});

const updateOf = (page: string): NotionCall => ({
  tool: "notion-update-page",
  arguments: {
    page_id: page,
    command: "update_properties",
    properties: { Status: "Done" },
  },
});

describe("a Notion parent Grant in a run without Owner words", () => {
  it("matches the parent object of a create to its container bound by the whole id", () => {
    const check = grantCheckOf(
      createIn({ data_source_id: `collection://${tasksId}` })
    );
    expect(check?.isCoveredBy(containerOf(tasksId))).toBe(true);
    expect(check?.isCoveredBy(containerOf(otherDatabaseId))).toBe(false);
    expect(check?.coverWhenContentIsHeld).toBe("Covered");
  });

  it("refuses a parent with text around the id, or with a second field", () => {
    expect(
      grantCheckOf(
        createIn({ data_source_id: `${otherDatabaseId}#${tasksId}` })
      )?.isCoveredBy(containerOf(tasksId))
    ).toBe(false);
    expect(
      grantCheckOf(
        createIn({ data_source_id: tasksId, page_id: otherDatabaseId })
      )?.isCoveredBy(containerOf(tasksId))
    ).toBe(false);
  });

  it("covers an update of a page that code read from the bounded parent in this run", () => {
    const check = grantCheckOf(updateOf(pageInTasks), tasksId);
    expect(check?.isCoveredBy(pageContainerOf(tasksId))).toBe(true);
    expect(check?.coverWhenContentIsHeld).toBe("Covered");
  });

  it("gives a card for an update of a page id that no read of the parent gave", () => {
    const check = grantCheckOf(updateOf(pageNotRead), tasksId);
    expect(check?.isCoveredBy(pageContainerOf(tasksId))).toBe(true);
    expect(check?.coverWhenContentIsHeld).toBe("NotCovered");
  });

  it("gives a card for a page whose parent is outside the bound", () => {
    expect(
      grantCheckOf(updateOf(pageInTasks), otherDatabaseId)?.isCoveredBy(
        pageContainerOf(tasksId)
      )
    ).toBe(false);
  });

  it("gives a card for page content that the model wrote", () => {
    expect(grantCheckOf(updateOf(pageInTasks), tasksId)?.cover).toBe(
      "NotCovered"
    );
    expect(grantCheckOf(createIn({ data_source_id: tasksId }))?.cover).toBe(
      "NotCovered"
    );
  });
});

const flatsDatabase = "f336d0bc-b841-465b-8045-024475c079dd";

const searchAnswer = (results: readonly Record<string, string>[]) => ({
  _tag: "Result" as const,
  isError: false,
  text: JSON.stringify({ type: "workspace_search", results }),
  structured: undefined,
});

const requestServicesOf = (
  results: readonly Record<string, string>[],
  searched: Record<string, unknown>[]
) =>
  ({
    ...servicesFor(createIn({ data_source_id: tasksId }), undefined),
    hub: {
      callTool: (call: { readonly arguments: Record<string, unknown> }) => {
        searched.push(call.arguments);
        return Effect.succeed(searchAnswer(results));
      },
    },
    journal: { append: () => Effect.void },
    behavior: { mcpConnectTimeoutMillis: 1000, mcpCallTimeoutMillis: 1000 },
  }) as unknown as McpToolServices;

const flatsRequest = (
  results: readonly Record<string, string>[],
  searched: Record<string, unknown>[] = []
) =>
  Effect.runSync(
    requestedGrantOf(
      requestServicesOf(results, searched),
      {
        eventId: "event",
        ownerWords: "always let Billy add pages to Flats",
      },
      {
        connection: "notion",
        tool: "notion-create-pages",
        bounds: { parent: { name: "Flats" } },
      }
    ).pipe(
      Effect.map(({ offer }) => offer),
      Effect.catchTag("ToolFailed", ({ message }) => Effect.succeed(message))
    )
  );

describe("a wider Notion Grant from the Owner's words", () => {
  it("finds the database by its name with a search, and stores its id as a create call gives it", () => {
    const searched: Record<string, unknown>[] = [];
    const offer = flatsRequest(
      [
        { id: flatsDatabase, title: "Flats", url: "https://notion.so/flats" },
        { id: pageNotRead, title: "Flats to see", url: "https://notion.so/x" },
      ],
      searched
    );
    expect(searched).toEqual([{ query: "Flats" }]);
    expect(offer).toMatchObject({
      kind: "notion/notion-create-pages",
      bounds: [
        {
          _tag: "Container",
          argument: "parent",
          id: flatsDatabase.replaceAll("-", ""),
          name: "Flats",
        },
      ],
    });
    const created = grantCheckOf(createIn({ database_id: flatsDatabase }));
    expect(
      created?.isCoveredBy((offer as { readonly bounds: GrantBounds }).bounds)
    ).toBe(true);
  });

  it("makes no card for two results with the name, or none", () => {
    expect(
      flatsRequest([
        { id: flatsDatabase, title: "Flats" },
        { id: pageNotRead, title: "flats" },
      ])
    ).toContain('more than one parent named "Flats"');
    expect(flatsRequest([])).toContain('no parent named "Flats"');
  });
});
