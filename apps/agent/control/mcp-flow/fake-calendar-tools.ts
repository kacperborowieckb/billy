import type { FakeMcpTool } from "../fake-mcp-tools.ts";

const text = { type: "string" };

const texts = { type: "array", items: text };

const instant = { type: "string", format: "date-time" };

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
        startTime: instant,
        endTime: instant,
        pageSize: { type: "integer", format: "int32" },
        fullText: text,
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
    description: "Creates a calendar event.",
    inputSchema: {
      type: "object",
      properties: {
        calendarId: text,
        summary: text,
        startTime: text,
        endTime: text,
        timeZone: text,
        attendeeEmails: texts,
        notificationLevel: text,
      },
      required: ["summary", "startTime", "endTime"],
    },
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
    description: "Deletes a calendar event.",
    inputSchema: eventSchema({ notificationLevel: text }, []),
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
