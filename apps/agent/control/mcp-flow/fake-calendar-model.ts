import { callMcpToolToolName } from "../../src/mcp/mcp-tool-names.ts";
import { calendarCatalogEntry } from "./calendar-profile-entry.ts";
import { fakeCalendarTeamId } from "./fake-calendar.ts";

export const fakeCalendarReadPrefix = "calendar read ";

export const fakeCalendarDeletePrefix = "calendar delete ";

export const fakeCalendarCreatePrefix = "calendar create ";

const eventArguments = (eventId: string) => ({
  eventId,
  calendarId: fakeCalendarTeamId,
});

const newEventArguments = (summary: string) => ({
  summary,
  startTime: "2026-12-03T08:00:00",
  endTime: "2026-12-03T10:00:00",
  calendarId: fakeCalendarTeamId,
  attendeeEmails: ["ana@example.com"],
});

const commands = [
  {
    prefix: fakeCalendarReadPrefix,
    tool: "get_event",
    argumentsOf: eventArguments,
  },
  {
    prefix: fakeCalendarDeletePrefix,
    tool: "delete_event",
    argumentsOf: eventArguments,
  },
  {
    prefix: fakeCalendarCreatePrefix,
    tool: "create_event",
    argumentsOf: newEventArguments,
  },
] as const;

const commandOf = (ownerText: string) =>
  commands.find(({ prefix }) => ownerText.startsWith(prefix));

export const isFakeCalendarMessage = (ownerText: string) =>
  commandOf(ownerText) !== undefined;

export const fakeCalendarMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  const command = commandOf(ownerText);
  if (command === undefined || toolResult !== undefined) {
    return { role: "assistant", content: "I asked for your Approval." };
  }
  return {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id: `calendar-${command.tool}`,
        type: "function",
        function: {
          name: callMcpToolToolName,
          arguments: JSON.stringify({
            connection: calendarCatalogEntry.catalogId,
            tool: command.tool,
            arguments: command.argumentsOf(
              ownerText.slice(command.prefix.length)
            ),
          }),
        },
      },
    ],
  };
};
