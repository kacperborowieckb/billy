import { mcpCatalogToolOf } from "../../src/mcp/mcp-catalog.ts";
import type { FakeMcpTool } from "../fake-mcp-tools.ts";
import { calendarCatalogEntry } from "./calendar-profile-entry.ts";

const pinnedDefinitionOf = (toolName: string) => {
  const definition = mcpCatalogToolOf(
    calendarCatalogEntry,
    toolName
  )?.pinnedDefinition;
  if (definition === undefined) {
    throw new Error(`The Google Calendar profile does not pin ${toolName}`);
  }
  return definition;
};

const text = { type: "string" };

const texts = { type: "array", items: text };

const eventSchema = (
  properties: Record<string, unknown>,
  required: readonly string[]
) => ({
  type: "object",
  properties: { eventId: text, calendarId: text, ...properties },
  required: ["eventId", ...required],
});

const changing = { readOnlyHint: false, destructiveHint: false };

export const fakeCalendarTools: readonly FakeMcpTool[] = [
  {
    name: "list_events",
    description: "Returns events on the given calendar.",
    inputSchema: {
      type: "object",
      properties: {
        startTime: text,
        endTime: text,
        pageSize: { type: "integer", format: "int32" },
        fullText: text,
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: "list_calendars",
    description: "Returns the calendars on the user's calendar list.",
    inputSchema: {
      type: "object",
      properties: {
        pageSize: { type: "integer", format: "int32" },
        pageToken: text,
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: "get_event",
    description: "Returns a single event on the given calendar.",
    inputSchema: eventSchema({}, []),
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: "create_event",
    ...pinnedDefinitionOf("create_event"),
    annotations: changing,
  },
  {
    name: "update_event",
    description: "Updates a calendar event.",
    inputSchema: eventSchema(
      {
        summary: text,
        startTime: text,
        endTime: text,
        addedAttendeeEmails: texts,
        removedAttendeeEmails: texts,
        notificationLevel: text,
      },
      []
    ),
    annotations: changing,
  },
  {
    name: "delete_event",
    ...pinnedDefinitionOf("delete_event"),
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: "respond_to_event",
    description: "Responds to an event.",
    inputSchema: eventSchema(
      {
        responseStatus: text,
        responseComment: text,
        notificationLevel: text,
      },
      ["responseStatus"]
    ),
    annotations: changing,
  },
];
