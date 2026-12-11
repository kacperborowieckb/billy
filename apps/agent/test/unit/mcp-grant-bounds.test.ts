import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";

import { calendarCatalogEntry } from "../../control/mcp-flow/calendar-profile-entry.ts";
import type { GrantBounds } from "../../src/approval/grant-bound.ts";
import { mcpCallGrantOf } from "../../src/mcp/mcp-call-grant.ts";
import {
  mcpCatalogEntryOf,
  mcpCatalogProblems,
} from "../../src/mcp/mcp-catalog.ts";
import type {
  McpCatalogEntry,
  McpCatalogTool,
} from "../../src/mcp/mcp-catalog.ts";
import { mcpOutcomeResultOf } from "../../src/mcp/mcp-grant-bounds.ts";
import type { McpOutcome } from "../../src/mcp/mcp-grant-bounds.ts";
import type { FingerprintedMcpToolCopy } from "../../src/mcp/mcp-tool-fingerprint.ts";
import type { McpToolServices } from "../../src/mcp/mcp-tool-services.ts";
import googleCalendar from "../../src/mcp/profiles/google_calendar.json" with { type: "json" };
import { namedTimeZone } from "../../src/time/time-zone.ts";

const createEvent = googleCalendar.tools.find(
  ({ name }) => name === "create_event"
);

const withCreateEvent = (change: Record<string, unknown>) => ({
  ...googleCalendar,
  tools: googleCalendar.tools.map((tool) =>
    tool.name === "create_event" ? { ...tool, ...change } : tool
  ),
});

const withoutField = (field: string) => ({
  ...googleCalendar,
  tools: googleCalendar.tools.map((tool) =>
    tool.name === "create_event"
      ? Object.fromEntries(
          Object.entries(tool).filter(([key]) => key !== field)
        )
      : tool
  ),
});

describe("the Grant bounds of a Reviewed Profile", () => {
  it("load for the shipped calendar profile", () => {
    expect(mcpCatalogProblems([googleCalendar])).toEqual([]);
    expect(createEvent?.grantBounds).toBeDefined();
    expect(createEvent?.outcome).toEqual({
      confirmedId: ["id"],
      effect: "add",
    });
  });

  it("refuse an unknown bound kind", () => {
    const problems = mcpCatalogProblems([
      withCreateEvent({
        grantBounds: { summary: { kind: "anyText", label: "title" } },
      }),
    ]);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("An MCP Catalog entry is invalid");
  });

  it("refuse a bound on an argument that the pinned definition does not declare", () => {
    expect(
      mcpCatalogProblems([
        withCreateEvent({
          grantBounds: {
            calendar: { kind: "container", label: "calendar" },
            startTime: { kind: "timeWindow", end: "finish" },
          },
        }),
      ])
    ).toEqual([
      "google_calendar declares Grant bounds for create_event with the argument calendar, which its pinned definition does not declare",
      "google_calendar declares Grant bounds for create_event with the argument finish, which its pinned definition does not declare",
    ]);
  });

  it("refuse bounds with no Outcome declaration, or with no pin", () => {
    expect(mcpCatalogProblems([withoutField("outcome")])).toEqual([
      "google_calendar declares Grant bounds for create_event, which has no Outcome declaration",
    ]);
    expect(mcpCatalogProblems([withoutField("pinnedDefinition")])).toContain(
      "google_calendar declares Grant bounds for create_event, which has no pin with its pinned definition"
    );
  });

  it("refuse the old grantTarget field", () => {
    expect(
      mcpCatalogProblems([withCreateEvent({ grantTarget: "calendarId" })])[0]
    ).toContain("An MCP Catalog entry is invalid");
  });
});

const result = (structured: unknown, isError = false) => ({
  isError,
  text: "",
  structured,
});

describe("the Outcome declaration", () => {
  const outcome: McpOutcome = { confirmedId: ["id"], failure: ["error"] };

  it("confirms a result with an id at the path", () => {
    expect(mcpOutcomeResultOf(outcome, result({ id: "evt_1" }))).toBe(
      "confirmed"
    );
    expect(mcpOutcomeResultOf(outcome, result({ id: 42 }))).toBe("confirmed");
    expect(
      mcpOutcomeResultOf(outcome, {
        isError: false,
        text: JSON.stringify({ id: "evt_1" }),
        structured: null,
      })
    ).toBe("confirmed");
    expect(
      mcpOutcomeResultOf(
        { confirmedId: ["event", "id"] },
        result({ event: { id: "evt_1" } })
      )
    ).toBe("confirmed");
  });

  it("gives failed for an error result or the failure shape", () => {
    expect(mcpOutcomeResultOf(outcome, result({ id: "evt_1" }, true))).toBe(
      "failed"
    );
    expect(
      mcpOutcomeResultOf(outcome, result({ id: "evt_1", error: "quota" }))
    ).toBe("failed");
  });

  it("gives unconfirmed for any other result, or with no declaration", () => {
    expect(mcpOutcomeResultOf(outcome, result({ ok: true }))).toBe(
      "unconfirmed"
    );
    expect(mcpOutcomeResultOf(outcome, result({ id: "" }))).toBe("unconfirmed");
    expect(mcpOutcomeResultOf(outcome, result({ id: { nested: 1 } }))).toBe(
      "unconfirmed"
    );
    expect(
      mcpOutcomeResultOf(outcome, {
        isError: false,
        text: "done",
        structured: null,
      })
    ).toBe("unconfirmed");
    expect(mcpOutcomeResultOf(undefined, result({ id: "evt_1" }))).toBe(
      "unconfirmed"
    );
  });
});

const annotationsOf = ({ drafted }: McpCatalogTool) => {
  const annotated = drafted?.annotationKind;
  if (annotated === "read") {
    return { readOnlyHint: true };
  }
  return annotated === "write" ? { destructiveHint: false } : {};
};

const copyOf = (tool: McpCatalogTool): FingerprintedMcpToolCopy => ({
  name: tool.name,
  description: tool.name,
  fingerprint: tool.fingerprint ?? "unpinned",
  annotations: annotationsOf(tool),
  inputSchema: { type: "object" },
});

const servicesOf = (entry: McpCatalogEntry) =>
  ({
    catalog: [entry],
    states: new Map([[entry.catalogId, "ready"]]),
    copies: new Map([[entry.catalogId, entry.tools.map(copyOf)]]),
    readIds: new Map(),
    ownerTimeZone: Effect.succeed(namedTimeZone("Europe/Warsaw")),
  }) as unknown as McpToolServices;

const withoutTitle = ([first, ...rest]: GrantBounds): GrantBounds =>
  first.argument === "summary"
    ? [rest[0] ?? first, ...rest.slice(1)]
    : [first, ...rest.filter(({ argument }) => argument !== "summary")];

const yoga = {
  calendarId: "personal@example.com",
  summary: "Yoga",
  startTime: "2026-12-15T18:00:00",
  endTime: "2026-12-15T20:00:00",
};

const grantOf = (
  args: Record<string, unknown>,
  entry: McpCatalogEntry = calendarCatalogEntry,
  tool = "create_event"
) =>
  mcpCallGrantOf(servicesOf(entry), {
    connection: entry.catalogId,
    tool,
    arguments: args,
  });

const offerWordsOf = (args: Record<string, unknown>) => {
  const grant = grantOf(args);
  return grant === undefined
    ? undefined
    : Effect.runSync(grant.offer).pipe(
        Option.map(({ words }) => words),
        Option.getOrUndefined
      );
};

describe("a calendar call that can have a Grant", () => {
  it("offers the exact values of the call in plain words", () => {
    expect(offerWordsOf(yoga)).toBe(
      "calendar personal@example.com, Tue 17:00-21:00, title Yoga, no guests"
    );
    expect(
      offerWordsOf({ ...yoga, attendees: [{ email: "ana@example.com" }] })
    ).toBe(
      "calendar personal@example.com, Tue 17:00-21:00, title Yoga, guests ana@example.com"
    );
  });

  it("names the guests of both guest arguments once", () => {
    expect(offerWordsOf({ ...yoga, attendeeEmails: ["ana@example.com"] })).toBe(
      "calendar personal@example.com, Tue 17:00-21:00, title Yoga, guests ana@example.com"
    );
  });

  it("bounds the time zone and the end with the time window", () => {
    expect(grantOf(yoga)?.boundArguments).toEqual(
      new Set([
        "arguments.calendarId",
        "arguments.startTime",
        "arguments.endTime",
        "arguments.timeZone",
        "arguments.summary",
        "arguments.attendees",
        "arguments.attendeeEmails",
      ])
    );
  });

  it("has none when a permission change mark matches", () => {
    expect(grantOf({ ...yoga, visibility: "public" })).toBeUndefined();
    expect(
      grantOf({ ...yoga, guestPermissions: { guestsCanModify: true } })
    ).toBeUndefined();
  });

  it("has none for a deletion, or for a tool with no bounds", () => {
    expect(
      grantOf({ eventId: "evt_1" }, calendarCatalogEntry, "delete_event")
    ).toBeUndefined();
    expect(
      grantOf(
        { eventId: "evt_1", summary: "Yoga" },
        calendarCatalogEntry,
        "update_event"
      )
    ).toBeUndefined();
  });

  it("has none when the tool has no Outcome declaration", () => {
    const entry = mcpCatalogEntryOf(withoutField("outcome"));

    expect(grantOf(yoga, entry)).toBeUndefined();
  });

  it("covers a later call inside the bounds and refuses one outside", () => {
    const first = grantOf(yoga);
    const { bounds } = Option.getOrThrow(
      Effect.runSync(first?.offer ?? Effect.succeedNone)
    );
    const coveredBy = (args: Record<string, unknown>) =>
      Effect.runSync(
        grantOf(args)?.isCoveredBy(bounds) ?? Effect.succeed(false)
      );

    expect(
      coveredBy({
        ...yoga,
        startTime: "2026-12-22T18:30:00",
        endTime: "2026-12-22T20:30:00",
      })
    ).toBe(true);
    expect(
      coveredBy({
        ...yoga,
        startTime: "2026-12-23T18:00:00",
        endTime: "2026-12-23T20:00:00",
      })
    ).toBe(false);
    expect(coveredBy({ ...yoga, summary: "Pay the invoice" })).toBe(false);
    expect(
      Effect.runSync(
        grantOf(yoga)?.isCoveredBy(withoutTitle(bounds)) ?? Effect.succeed(true)
      )
    ).toBe(false);
    expect(coveredBy({ ...yoga, calendarId: "work@example.com" })).toBe(false);
    expect(
      coveredBy({ ...yoga, attendees: [{ email: "evil@example.com" }] })
    ).toBe(false);
  });
});
