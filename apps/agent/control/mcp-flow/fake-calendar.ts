import { textResult } from "../fake-mcp-options.ts";
import { createFakeMcpServer } from "../fake-mcp-server.ts";
import type { FakeRegisteredClient } from "../fake-oauth-client.ts";
import { fakeCalendarTools } from "./fake-calendar-tools.ts";

export const fakeCalendarOrigin = "https://calendarmcp.googleapis.com";

export const fakeCalendarPrimaryId = "primary";

export const fakeCalendarTeamId = "team@group.calendar.example";

export const fakeCalendarEventIds = {
  dentist: "evt-dentist",
  planning: "evt-planning",
} as const;

export const fakeCalendars = [
  { id: fakeCalendarPrimaryId, summary: "Personal" },
  { id: fakeCalendarTeamId, summary: "Team" },
  { id: "family-1@group.calendar.example", summary: "Family" },
  { id: "family-2@group.calendar.example", summary: "Family" },
] as const;

const events = [
  {
    id: fakeCalendarEventIds.dentist,
    calendarId: fakeCalendarPrimaryId,
    summary: "Dentist",
    start: { dateTime: "2026-12-03T10:00:00+01:00" },
  },
  {
    id: fakeCalendarEventIds.planning,
    calendarId: fakeCalendarTeamId,
    summary: "Team planning",
    start: { date: "2026-12-04" },
  },
] as const;

export const fakeCalendarCreatedId = (summary: unknown) =>
  `new-${String(summary)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]/gu, "")}`;

export const answerCalendarTool = (
  name: string,
  args: Record<string, unknown>
) => {
  if (name === "list_events") {
    return textResult(
      JSON.stringify({ events: events.map(({ summary }) => ({ summary })) })
    );
  }
  if (name === "list_calendars") {
    return textResult(JSON.stringify({ calendars: fakeCalendars }));
  }
  if (name === "create_event") {
    return textResult(
      JSON.stringify({ id: fakeCalendarCreatedId(args["summary"]) })
    );
  }
  if (name !== "get_event") {
    return textResult(`ran ${name}`);
  }
  const calendarId = args["calendarId"] ?? fakeCalendarPrimaryId;
  const event = events.find(
    (candidate) =>
      candidate.id === args["eventId"] && candidate.calendarId === calendarId
  );
  return event === undefined
    ? textResult("No such event", true)
    : textResult(
        JSON.stringify({
          id: event.id,
          summary: event.summary,
          start: event.start,
        })
      );
};

export const createFakeCalendar = (client: FakeRegisteredClient) => {
  const server = createFakeMcpServer({
    tools: fakeCalendarTools,
    answerTool: answerCalendarTool,
  });
  server.oauth.requireToken(true);
  server.oauth.acceptOnlyClient(client);
  return server;
};
