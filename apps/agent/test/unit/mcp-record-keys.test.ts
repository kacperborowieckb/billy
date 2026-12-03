import { describe, expect, it } from "vitest";

import { calendarCatalogEntry } from "../../control/mcp-flow/calendar-profile-entry.ts";
import { mcpRecordKeysOf } from "../../src/mcp/mcp-record-keys.ts";

const catalog = [calendarCatalogEntry];
const connection = calendarCatalogEntry.catalogId;

const keyOf = (calendarId?: string) =>
  mcpRecordKeysOf(catalog, {
    connection,
    tool: "delete_event",
    arguments: {
      eventId: "evt-1",
      ...(calendarId === undefined ? {} : { calendarId }),
    },
  });

describe("the records that a call to a Connection changes", () => {
  it("names the event of a tool that targets one event", () => {
    for (const tool of ["update_event", "delete_event", "respond_to_event"]) {
      expect(
        mcpRecordKeysOf(catalog, {
          connection,
          tool,
          arguments: { eventId: "evt-1", calendarId: "primary" },
        })
      ).toEqual([`service:${connection}:evt-1|calendarId="primary"`]);
    }
  });

  it("names the calendar of the event, so the same event id in two calendars is two records", () => {
    expect(keyOf("work")).not.toEqual(keyOf("home"));
    expect(keyOf("work")).toEqual(keyOf("work"));
    expect(keyOf("work")).not.toEqual(keyOf());
  });

  it("names no record for a tool that targets none, or for an unknown Connection", () => {
    expect(
      mcpRecordKeysOf(catalog, {
        connection,
        tool: "create_event",
        arguments: { summary: "Gym" },
      })
    ).toEqual([]);
    expect(
      mcpRecordKeysOf(catalog, {
        connection: "unknown",
        tool: "delete_event",
        arguments: { eventId: "evt-1" },
      })
    ).toEqual([]);
    expect(
      mcpRecordKeysOf(catalog, { connection, tool: "delete_event" })
    ).toEqual([]);
  });
});
