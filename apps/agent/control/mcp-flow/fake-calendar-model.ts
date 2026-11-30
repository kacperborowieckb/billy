import { callMcpToolToolName } from "../../src/mcp/mcp-tool-names.ts";
import { calendarCatalogEntry } from "./calendar-profile-entry.ts";
import { fakeCalendarTeamId } from "./fake-calendar.ts";

export const fakeCalendarReadPrefix = "calendar read ";

export const fakeCalendarDeletePrefix = "calendar delete ";

const commands = [
  { prefix: fakeCalendarReadPrefix, tool: "get_event" },
  { prefix: fakeCalendarDeletePrefix, tool: "delete_event" },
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
            arguments: {
              eventId: ownerText.slice(command.prefix.length),
              calendarId: fakeCalendarTeamId,
            },
          }),
        },
      },
    ],
  };
};
