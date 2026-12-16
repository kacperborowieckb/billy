import { textResult } from "../fake-mcp-options.ts";
import { createFakeMcpServer } from "../fake-mcp-server.ts";
import type { FakeMcpCallParams } from "../fake-mcp-server.ts";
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

const dayIn = (days: number) =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

export const fakeListedEvents = (titles: readonly string[], days: number) =>
  textResult(
    JSON.stringify({
      events: titles.map((summary) => ({
        id: fakeCalendarCreatedId(summary),
        summary,
        start: { date: dayIn(days) },
      })),
    })
  );

export const fakeCalendarCreatedId = (summary: unknown) =>
  `new-${String(summary)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]/gu, "")}`;

export const fakeCalendarDeleteQuestion = {
  resultType: "input_required",
  inputRequests: {
    approval_choice: {
      method: "elicitation/create",
      params: {
        mode: "form",
        message: "Delete this event?",
        requestedSchema: {
          type: "object",
          required: ["approval_choice"],
          properties: {
            approval_choice: {
              type: "string",
              title: "Allow Billy to use delete_event?",
              enum: ["ALLOW_ONCE", "DENY_ONCE"],
              enumNames: ["Allow once", "Don't allow"],
            },
          },
        },
      },
    },
  },
  requestState: "calendar-delete-state",
} as const;

const fakeCalendarDenied = textResult(
  "Action canceled. The user declined the confirmation request.",
  true
);

const allowsOnce = (params: FakeMcpCallParams | undefined) =>
  JSON.stringify(params?.inputResponses) ===
    JSON.stringify({
      approval_choice: {
        action: "accept",
        content: { approval_choice: "ALLOW_ONCE" },
      },
    }) && params?.requestState === fakeCalendarDeleteQuestion.requestState;

const answerDelete = (params: FakeMcpCallParams | undefined) => {
  if (params?.inputResponses === undefined) {
    return fakeCalendarDeleteQuestion;
  }
  return allowsOnce(params)
    ? textResult("ran delete_event")
    : fakeCalendarDenied;
};

export const answerCalendarTool = (
  name: string,
  args: Record<string, unknown>,
  params?: FakeMcpCallParams
) => {
  if (name === "delete_event") {
    return answerDelete(params);
  }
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
  server.speakModernEra(true);
  server.oauth.requireToken(true);
  server.oauth.acceptOnlyClient(client);
  return server;
};
