import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";

import { mcpCallGrantOf } from "../../src/mcp/mcp-call-grant.ts";
import {
  mcpCatalogEntryOf,
  mcpCatalogProblems,
} from "../../src/mcp/mcp-catalog.ts";
import type { McpCatalogTool } from "../../src/mcp/mcp-catalog.ts";
import { runContainerReads } from "../../src/mcp/mcp-container-reads.ts";
import {
  mcpEarlierStateKeyOf,
  mcpEarlierStateOf,
} from "../../src/mcp/mcp-earlier-read.ts";
import type {
  McpEarlierRead,
  McpEarlierState,
} from "../../src/mcp/mcp-earlier-read.ts";
import { mcpOutcomeResultOf } from "../../src/mcp/mcp-grant-bounds.ts";
import { mcpInverseArgumentsOf } from "../../src/mcp/mcp-inverse-call.ts";
import type { FingerprintedMcpToolCopy } from "../../src/mcp/mcp-tool-fingerprint.ts";
import { mcpCallClass } from "../../src/mcp/mcp-tool-services.ts";
import type {
  McpCallInput,
  McpToolServices,
} from "../../src/mcp/mcp-tool-services.ts";
import notion from "../../src/mcp/profiles/notion.json" with { type: "json" };
import { namedTimeZone } from "../../src/time/time-zone.ts";

const entry = mcpCatalogEntryOf(notion);

const toolNamed = (name: string) => {
  const tool = entry.tools.find((listed) => listed.name === name);
  if (tool === undefined) {
    throw new Error(`no tool ${name}`);
  }
  return tool;
};

const createPages = toolNamed("notion-create-pages");
const updatePage = toolNamed("notion-update-page");
const earlierRead = updatePage.inverse?.earlierRead as McpEarlierRead;

const annotationsOf = ({ drafted }: McpCatalogTool) => {
  switch (drafted?.annotationKind) {
    case "read": {
      return { readOnlyHint: true };
    }
    case "write": {
      return { readOnlyHint: false, destructiveHint: false };
    }
    default: {
      return { readOnlyHint: false, destructiveHint: true };
    }
  }
};

const copyOf = (tool: McpCatalogTool): FingerprintedMcpToolCopy => ({
  name: tool.name,
  description: tool.pinnedDefinition?.description ?? tool.name,
  fingerprint: tool.fingerprint ?? "unpinned",
  annotations: annotationsOf(tool),
  inputSchema: tool.pinnedDefinition?.inputSchema ?? { type: "object" },
});

const servicesWith = (earlier?: readonly [McpCallInput, McpEarlierState]) =>
  ({
    catalog: [entry],
    states: new Map([[entry.catalogId, "ready"]]),
    copies: new Map([[entry.catalogId, entry.tools.map(copyOf)]]),
    readIds: new Map(),
    containerReads: runContainerReads(),
    earlierStates: new Map(
      earlier === undefined
        ? []
        : [[mcpEarlierStateKeyOf(earlier[0]), earlier[1]]]
    ),
    ownerTimeZone: Effect.succeed(namedTimeZone("Europe/Warsaw")),
  }) as unknown as McpToolServices;

const flatsId = "f336d0bc-b841-465b-8045-024475c079dd";
const tasksId = "69a11776-0c3b-4f2e-9d6a-5b1c2e3f4a5b";
const pageId = "3f20509d-d76d-81a9-8a48-ebb7c86a786e";

const callOf = (tool: string, args: Record<string, unknown>): McpCallInput => ({
  connection: entry.catalogId,
  tool,
  arguments: args,
});

const flat = (title: string) => ({ properties: { title } });

const createIn = (parent: unknown, extra: Record<string, unknown> = {}) =>
  callOf("notion-create-pages", {
    parent,
    pages: [flat("Flat on Odyńca 12")],
    ...extra,
  });

const statusUpdate = (properties: Record<string, unknown>) =>
  callOf("notion-update-page", {
    page_id: pageId,
    command: "update_properties",
    properties,
  });

const tasksPage: McpEarlierState = {
  values: {
    Name: "Pay rent",
    Status: "Todo",
    "date:Due:start": "2026-12-13",
    "date:Due:is_datetime": 0,
  },
  parent: tasksId.replaceAll("-", ""),
};

const offerOf = (services: McpToolServices, call: McpCallInput) =>
  Option.getOrUndefined(
    Effect.runSync(mcpCallGrantOf(services, call)?.offer ?? Effect.succeedNone)
  );

const coveredBy = (
  bounds: NonNullable<ReturnType<typeof offerOf>>["bounds"],
  services: McpToolServices,
  call: McpCallInput
) =>
  Effect.runSync(
    mcpCallGrantOf(services, call)?.isCoveredBy(bounds) ?? Effect.succeed(false)
  );

const fetchEnvelope = (body: string) =>
  JSON.stringify({
    metadata: { type: "page" },
    title: "Pay rent",
    url: `https://www.notion.so/${pageId.replaceAll("-", "")}`,
    text: body,
  });

const rowText = (properties: string, ancestors: string) =>
  [
    `Here is the result of "fetch" for the Page with URL https://app.notion.com/p/${pageId}:`,
    `<page url="https://app.notion.com/p/${pageId}">`,
    ancestors,
    "<properties>",
    properties,
    "</properties>",
    "<content>Call the landlord.</content>",
    "</page>",
  ].join("\n");

const tasksAncestors = [
  "<ancestor-path>",
  `<parent-data-source url="collection://${tasksId}" name="Tasks"/>`,
  '<ancestor-2-database url="https://app.notion.com/p/c125" title="Tasks"/>',
  "</ancestor-path>",
].join("\n");

const createResult = (ids: readonly string[]) => ({
  text: JSON.stringify({
    pages: ids.map((id) => ({ id, url: `https://www.notion.so/${id}` })),
  }),
  structured: undefined,
});

const resultOf = (content: unknown) => ({
  isError: false,
  text: JSON.stringify(content),
  structured: undefined,
});

const withCreate = (change: Record<string, unknown>) => ({
  ...notion,
  tools: notion.tools.map((tool) =>
    tool.name === "notion-create-pages" ? { ...tool, ...change } : tool
  ),
});

describe("the shipped Notion profile", () => {
  it("loads with the page write inverses, bounds, and Outcome declarations", () => {
    expect(mcpCatalogProblems([notion])).toEqual([]);
    expect(createPages.outcome).toEqual({
      confirmedId: ["pages", "id"],
      effect: "add",
    });
    expect(updatePage.outcome).toEqual({
      confirmedId: ["page_id"],
      effect: "change",
    });
  });
});

describe("the class of a Notion page write", () => {
  const services = servicesWith();

  it("makes a page create Undoable, and Lasting when it may run later or sets more", () => {
    expect(mcpCallClass(services, createIn({ data_source_id: flatsId }))).toBe(
      "Undoable"
    );
    expect(
      mcpCallClass(
        services,
        createIn({ data_source_id: flatsId }, { allow_async: true })
      )
    ).toBe("Lasting");
    expect(
      mcpCallClass(
        services,
        callOf("notion-create-pages", {
          pages: Array.from({ length: 21 }, (_, index) => flat(`${index}`)),
        })
      )
    ).toBe("Lasting");
  });

  it("makes a property update Undoable only after code read each old value", () => {
    const update = statusUpdate({ Status: "Done" });

    expect(mcpCallClass(services, update)).toBe("Lasting");
    expect(mcpCallClass(servicesWith([update, tasksPage]), update)).toBe(
      "Undoable"
    );

    const unread = statusUpdate({ Status: "Done", Priority: "High" });
    expect(mcpCallClass(servicesWith([unread, tasksPage]), unread)).toBe(
      "Lasting"
    );
  });

  it("keeps every other page update Lasting or destructive, also with a read", () => {
    const withIcon = callOf("notion-update-page", {
      page_id: pageId,
      command: "update_properties",
      properties: { Status: "Done" },
      icon: "icons/pizza_blue",
    });
    const insertion = callOf("notion-update-page", {
      page_id: pageId,
      command: "insert_content",
      content: "Buy milk",
    });

    expect(mcpCallClass(servicesWith([withIcon, tasksPage]), withIcon)).toBe(
      "Lasting"
    );
    expect(mcpCallClass(servicesWith([insertion, tasksPage]), insertion)).toBe(
      "Lasting"
    );
  });

  it("asks for a property that mentions a person, also with a read", () => {
    const person = statusUpdate({ Owner: ["user://8d2b"] });

    expect(
      mcpCallClass(
        servicesWith([person, { ...tasksPage, values: { Owner: [] } }]),
        person
      )
    ).toBe("Lasting");
  });
});

describe("a Grant for Notion page writes", () => {
  it("bounds a page create to its parent, in any form of the same id", () => {
    const services = servicesWith();
    const offer = offerOf(
      services,
      createIn({ data_source_id: `collection://${flatsId}` })
    );

    expect(offer?.words).toBe(`parent ${flatsId.replaceAll("-", "")}`);
    const bounds = offer?.bounds;
    if (bounds === undefined) {
      throw new Error("no offer");
    }
    expect(
      coveredBy(
        bounds,
        services,
        createIn({ data_source_id: flatsId, type: "data_source_id" })
      )
    ).toBe(true);
    expect(
      coveredBy(bounds, services, createIn({ data_source_id: tasksId }))
    ).toBe(false);
    expect(
      coveredBy(
        bounds,
        services,
        createIn({ data_source_id: flatsId, page_id: tasksId })
      )
    ).toBe(false);
    expect(
      coveredBy(
        bounds,
        services,
        createIn({ data_source_id: flatsId, type: "page_id" })
      )
    ).toBe(false);
    expect(coveredBy(bounds, services, createIn(undefined))).toBe(false);
    for (const disguised of [
      `${tasksId}#${flatsId}`,
      `https://www.notion.so/${tasksId}?p=${flatsId}`,
      `https://www.notion.so/${tasksId}/${flatsId}`,
      `Tasks-${flatsId}`,
    ]) {
      expect(
        coveredBy(bounds, services, createIn({ page_id: disguised })),
        disguised
      ).toBe(false);
    }
  });

  it("bounds a page update to the parent that code read for that page", () => {
    const update = statusUpdate({ Status: "Done" });
    const read = servicesWith([update, tasksPage]);
    const offer = offerOf(read, update);

    expect(offer?.words).toBe(`parent ${tasksId.replaceAll("-", "")}`);
    const bounds = offer?.bounds;
    if (bounds === undefined) {
      throw new Error("no offer");
    }
    expect(coveredBy(bounds, read, update)).toBe(true);
    expect(coveredBy(bounds, servicesWith(), update)).toBe(false);
    expect(
      coveredBy(
        bounds,
        servicesWith([update, { ...tasksPage, parent: flatsId }]),
        update
      )
    ).toBe(false);
    expect(offerOf(servicesWith(), update)).toBeUndefined();
  });
});

describe("the earlier read of a Notion page", () => {
  it("gives the properties and the parent data source of a row", () => {
    const state = mcpEarlierStateOf(
      earlierRead,
      fetchEnvelope(
        rowText(
          '{"Name":"Pay rent","Status":"Todo","date:Due:start":"2026-12-13"}',
          tasksAncestors
        )
      )
    );

    expect(Option.getOrUndefined(state)).toEqual({
      values: {
        Name: "Pay rent",
        Status: "Todo",
        "date:Due:start": "2026-12-13",
      },
      parent: tasksId.replaceAll("-", ""),
    });
  });

  it("reads the id at the end of a parent page URL", () => {
    const pageParent = rowText(
      '{"Status":"Todo"}',
      `<ancestor-path>\n<parent-page url="https://app.notion.com/p/Rent-${flatsId.replaceAll("-", "")}"/>\n</ancestor-path>`
    );

    expect(
      Option.getOrUndefined(
        mcpEarlierStateOf(earlierRead, fetchEnvelope(pageParent))
      )?.parent
    ).toBe(flatsId.replaceAll("-", ""));
  });

  it("gives nothing when the parent is missing or stands after the properties", () => {
    const noParent = rowText(
      '{"Status":"Todo"}',
      "<ancestor-path>\n</ancestor-path>"
    );
    const parentInContent = [
      "<page>",
      "<properties>",
      '{"Status":"Todo"}',
      "</properties>",
      `<content><ancestor-path><parent-page url="${flatsId}"/></ancestor-path></content>`,
      "</page>",
    ].join("\n");

    expect(
      Option.isNone(mcpEarlierStateOf(earlierRead, fetchEnvelope(noParent)))
    ).toBe(true);
    expect(
      Option.isNone(
        mcpEarlierStateOf(earlierRead, fetchEnvelope(parentInContent))
      )
    ).toBe(true);
    expect(Option.isNone(mcpEarlierStateOf(earlierRead, "not json"))).toBe(
      true
    );
  });
});

describe("the inverse of a Notion page write", () => {
  it("moves each created page to the trash", () => {
    const { inverse } = createPages;
    const args = { pages: [flat("A"), flat("B")] };
    if (inverse === undefined) {
      throw new Error("no inverse");
    }

    expect(
      mcpInverseArgumentsOf(inverse, {
        args,
        result: createResult([pageId, flatsId]),
      })
    ).toEqual({ page_ids: [pageId, flatsId] });
    expect(
      mcpInverseArgumentsOf(inverse, { args, result: createResult([pageId]) })
    ).toBeUndefined();
    expect(
      mcpInverseArgumentsOf(inverse, {
        args,
        result: {
          text: JSON.stringify({ object: "async_task", id: "task_1" }),
          structured: undefined,
        },
      })
    ).toBeUndefined();
  });

  it("writes back the old value of each changed property", () => {
    const { inverse } = updatePage;
    if (inverse === undefined) {
      throw new Error("no inverse");
    }

    expect(
      mcpInverseArgumentsOf(inverse, {
        args: {
          page_id: pageId,
          command: "update_properties",
          properties: { Status: "Done", "date:Due:start": "2026-12-20" },
        },
        result: {
          text: JSON.stringify({ page_id: pageId }),
          structured: undefined,
        },
        earlier: tasksPage,
      })
    ).toEqual({
      page_id: pageId,
      command: "update_properties",
      properties: { Status: "Todo", "date:Due:start": "2026-12-13" },
    });
  });
});

describe("the Outcome of a Notion page write", () => {
  it("confirms a create only when each page has an id", () => {
    const { outcome } = createPages;

    expect(
      mcpOutcomeResultOf(outcome, resultOf({ pages: [{ id: pageId }] }))
    ).toBe("confirmed");
    expect(
      mcpOutcomeResultOf(
        outcome,
        resultOf({ pages: [{ id: pageId }, { url: "x" }] })
      )
    ).toBe("unconfirmed");
    expect(mcpOutcomeResultOf(outcome, resultOf({ pages: [] }))).toBe(
      "unconfirmed"
    );
    expect(
      mcpOutcomeResultOf(
        outcome,
        resultOf({ object: "async_task", id: "task_1", status: "queued" })
      )
    ).toBe("unconfirmed");
  });

  it("confirms an update with the page id", () => {
    expect(
      mcpOutcomeResultOf(updatePage.outcome, resultOf({ page_id: pageId }))
    ).toBe("confirmed");
  });
});

describe("the inverse checks of a Reviewed Profile", () => {
  it("refuse a list of result ids for an argument that takes one id, and an argument that the allowed list leaves out", () => {
    expect(
      mcpCatalogProblems([
        withCreate({
          inverse: {
            tool: "notion-delete-pages",
            arguments: {
              page_ids: {
                _tag: "ResultIds",
                path: ["pages", "id"],
                oneForEachOf: "pages",
              },
              user_confirmed: {
                _tag: "ResultIds",
                path: ["id"],
                oneForEachOf: "pages",
              },
            },
            onlyArguments: ["parent"],
          },
        }),
      ])
    ).toEqual([
      "notion declares an inverse for notion-create-pages that does not fit: the argument user_confirmed takes a list of result ids, but it is not a list of strings with no limit but its length",
      "notion declares an inverse for notion-create-pages that does not fit: it uses the argument pages, which it does not allow",
      "notion declares an inverse for notion-create-pages that does not fit: it uses the argument pages, which it does not allow",
    ]);
  });

  it("refuse earlier values with no earlier read, and a read parent with no parent in the read", () => {
    expect(
      mcpCatalogProblems([
        withCreate({
          inverse: {
            tool: "notion-update-page",
            arguments: {
              page_id: { _tag: "ResultField", field: "id" },
              command: { _tag: "CallArgument", argument: "creation_mode" },
              properties: { _tag: "EarlierValues", of: "parent" },
            },
          },
          grantBounds: {
            parent: { kind: "container", label: "parent", readParent: true },
          },
        }),
      ])
    ).toEqual(
      expect.arrayContaining([
        "notion declares Grant bounds for notion-create-pages with the container parent, which reads its parent, but no earlier read gives a parent",
        "notion declares an inverse for notion-create-pages that does not fit: the call has no object argument parent",
        "notion declares an inverse for notion-create-pages that does not fit: the argument properties takes earlier values, but no earlier read is declared",
      ])
    );
  });
});
