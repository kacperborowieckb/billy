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

const events = [
  {
    id: fakeCalendarEventIds.dentist,
    calendarId: fakeCalendarPrimaryId,
    summary: "Dentist",
  },
  {
    id: fakeCalendarEventIds.planning,
    calendarId: fakeCalendarTeamId,
    summary: "Team planning",
  },
] as const;

export const answerCalendarTool = (
  name: string,
  args: Record<string, unknown>
) => {
  if (name === "list_events") {
    return textResult(
      JSON.stringify({ events: events.map(({ summary }) => ({ summary })) })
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
    : textResult(JSON.stringify({ id: event.id, summary: event.summary }));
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
