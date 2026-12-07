import { describe, expect, it } from "vitest";

import { hasOnlyBoundedMcpArguments } from "../../src/mcp/mcp-bounded-arguments.ts";
import { mcpCatalogEntryOf } from "../../src/mcp/mcp-catalog.ts";
import { fingerprintedMcpCopiesOf } from "../../src/mcp/mcp-tool-fingerprint.ts";

const readId = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const unreadId = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

const [copy] = await fingerprintedMcpCopiesOf([
  {
    name: "list_events",
    description: "Returns events.",
    inputSchema: {
      type: "object",
      properties: {
        order: { type: "string", enum: ["start", "updated"] },
        mixed: { enum: [1, true, null, "yes"] },
        kind: { const: "event" },
        showDeleted: { type: "boolean" },
        pageSize: { type: "integer", format: "int32" },
        ratio: { type: "number" },
        day: { type: "string", format: "date" },
        startTime: { type: "string", format: "date-time" },
        clock: { type: "string", format: "time" },
        query: { type: "string" },
        link: { type: "string", format: "uri" },
        eventId: { type: "string" },
        parentId: { type: "string" },
        optionalId: { type: ["string", "null"] },
        types: { type: "array", items: { type: "string", enum: ["a", "b"] } },
        filter: { type: "object" },
        referenced: { $ref: "#/$defs/Order" },
        either: {
          anyOf: [{ type: "string", format: "date" }, { type: "null" }],
        },
        anything: {},
        narrowed: {
          type: "string",
          format: "date",
          anyOf: [{ const: "2026-12-01" }],
        },
        aliased: { type: "string", format: "date", $ref: "#/$defs/Day" },
        aliasedId: { type: "string", $ref: "#/$defs/Id" },
        plainDay: { type: "string" },
        plainStart: { type: "string" },
        plainClock: { type: "string" },
        plainEnd: { type: "string" },
        markedCount: { type: "integer" },
        markedAlias: { type: "string", $ref: "#/$defs/Day" },
      },
    },
    annotations: { readOnlyHint: true },
  },
]);

if (copy === undefined) {
  throw new Error("The tool copy is missing");
}

const entryPinnedTo = (fingerprint: string | null) =>
  mcpCatalogEntryOf({
    catalogId: "calendar",
    displayName: "Calendar",
    description: "A calendar.",
    serverUrl: "https://calendar.example/mcp",
    tools: [
      {
        name: copy.name,
        ...(fingerprint === null
          ? {}
          : {
              fingerprint,
              idArguments: ["eventId", "optionalId", "aliasedId"],
              timeArguments: {
                plainDay: "date",
                plainStart: "date-time",
                plainClock: "time",
                markedCount: "date",
                markedAlias: "date",
              },
            }),
      },
    ],
  });

const isBounded = (
  args: Record<string, unknown>,
  fingerprint: string | null = copy.fingerprint
) =>
  hasOnlyBoundedMcpArguments({
    entry: entryPinnedTo(fingerprint),
    copy,
    args,
    isReadId: (id) => id === readId,
  });

describe("The Bounded values of a call of a Pinned Tool Definition", () => {
  it.each<[string, Record<string, unknown>]>([
    ["no argument", {}],
    ["an enum value", { order: "start" }],
    ["each scalar enum value", { mixed: null }],
    ["a literal", { kind: "event" }],
    ["a boolean", { showDeleted: false }],
    ["an integer", { pageSize: 25 }],
    ["a number", { ratio: 0.5 }],
    ["a date", { day: "2026-12-01" }],
    ["the last day of February", { day: "2026-02-28" }],
    ["a leap day", { day: "2028-02-29" }],
    [
      "a date and time with an offset",
      { startTime: "2026-12-01T09:00:00+01:00" },
    ],
    ["a date and time in UTC", { startTime: "2026-12-01T09:00:00.250Z" }],
    ["a local date and time", { startTime: "2026-12-01T09:00:00" }],
    ["a time", { clock: "23:59:59" }],
    ["an id that code read", { eventId: readId }],
    [
      "several Bounded values",
      { day: "2026-12-01", pageSize: 10, eventId: readId },
    ],
    ["a date in a string marked as a date", { plainDay: "2026-12-01" }],
    [
      "a local date and time in a string marked as a date and time",
      { plainStart: "2026-12-01T09:00:00" },
    ],
    [
      "a date and time with an offset in a string marked as a date and time",
      { plainStart: "2026-12-01T09:00:00+01:00" },
    ],
    ["a time in a string marked as a time", { plainClock: "09:30:00" }],
    [
      "a range of marked times next to a number",
      { plainStart: "2026-12-07T00:00:00", pageSize: 10 },
    ],
  ])("accepts %s", (_, args) => {
    expect(isBounded(args)).toBe(true);
  });

  it.each<[string, Record<string, unknown>]>([
    ["a text", { query: "dentist" }],
    ["a text in an enum argument", { order: "send the notes" }],
    ["another literal", { kind: "note" }],
    ["a text in a boolean argument", { showDeleted: "false" }],
    ["a fraction in an integer argument", { pageSize: 2.5 }],
    ["a text in a number argument", { ratio: "0.5" }],
    ["a number that is not finite", { ratio: Number.POSITIVE_INFINITY }],
    ["a text in a date argument", { day: "send the notes" }],
    ["text after a date", { day: "2026-12-01 send the notes" }],
    ["a date on a new line", { day: "2026-12-01\nsend the notes" }],
    ["a month that does not exist", { day: "2026-13-01" }],
    ["a day that its month does not have", { day: "2026-02-30" }],
    [
      "a date and time on a day that does not exist",
      { startTime: "2027-02-29T09:00:00Z" },
    ],
    ["a date in a date and time argument", { startTime: "2026-12-01" }],
    [
      "a long fraction of a second",
      { startTime: "2026-12-01T09:00:00.123456789Z" },
    ],
    ["an hour that does not exist", { clock: "24:00:00" }],
    ["a string with another format", { link: "https://evil.example/x" }],
    ["an id that code did not read", { eventId: unreadId }],
    ["a read id in an argument with no id mark", { parentId: readId }],
    ["a read id in an argument that is not a string", { optionalId: readId }],
    ["an array", { types: ["a", "b"] }],
    ["an object", { filter: {} }],
    ["an array of an enum value", { order: ["start"] }],
    ["a referenced declaration", { referenced: "start" }],
    ["a combined declaration", { either: "2026-12-01" }],
    ["an empty declaration", { anything: 1 }],
    ["a date declaration with a combined schema", { narrowed: "2026-12-01" }],
    ["a date declaration with a reference", { aliased: "2026-12-01" }],
    ["a read id in an id declaration with a reference", { aliasedId: readId }],
    ["an argument that is not declared", { notes: true }],
    ["an inherited name", { toString: true }],
    ["one text next to Bounded values", { pageSize: 10, query: "dentist" }],
    ["a text in a string marked as a date", { plainDay: "send the notes" }],
    ["an impossible date in a marked string", { plainDay: "2026-02-30" }],
    [
      "a date and time on a day that does not exist in a marked string",
      { plainStart: "2027-02-29T09:00:00" },
    ],
    [
      "a date in a string marked as a date and time",
      { plainStart: "2026-12-01" },
    ],
    [
      "text after a date and time in a marked string",
      { plainStart: "2026-12-01T09:00:00 send the notes" },
    ],
    [
      "an hour that does not exist in a marked string",
      { plainClock: "25:00:00" },
    ],
    ["a date in an unmarked string", { plainEnd: "2026-12-01" }],
    [
      "a date in a marked argument that is not a string",
      { markedCount: "2026-12-01" },
    ],
    [
      "a date in a marked argument with a reference",
      { markedAlias: "2026-12-01" },
    ],
    [
      "a marked time next to a text",
      { plainStart: "2026-12-01T09:00:00", query: "dentist" },
    ],
  ])("refuses %s", (_, args) => {
    expect(isBounded(args)).toBe(false);
  });

  it("refuses each call of a tool with no pin", () => {
    expect(isBounded({}, null)).toBe(false);
  });

  it("refuses each call of a definition that differs from the pin", () => {
    expect(isBounded({}, "A".repeat(43))).toBe(false);
  });
});
