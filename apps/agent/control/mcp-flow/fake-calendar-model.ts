import { Option } from "effect";

import { grantsToolName } from "../../src/approval/grants-tool-names.ts";
import { callMcpToolToolName } from "../../src/mcp/mcp-tool-names.ts";
import { storedScriptToolName } from "../../src/stored-script/stored-script-values.ts";
import { triggerToolName } from "../../src/trigger/trigger-values.ts";
import { nextLocalMinute } from "../fake-schedule.ts";
import { calendarCatalogEntry } from "./calendar-profile-entry.ts";
import { fakeCalendarTeamId } from "./fake-calendar.ts";
import {
  fakeWeekPageMessage,
  fakeWeekPageRequest,
} from "./fake-week-page-model.ts";

export const fakeCalendarReadPrefix = "calendar read ";

export const fakeCalendarReadAnswer = "I read the event.";

export const fakeCalendarDeletePrefix = "calendar delete ";

export const fakeCalendarCreatePrefix = "calendar create ";

export const fakeCalendarAddPrefix = "calendar add ";

export const fakeCalendarBatchMessage = "calendar create five events";

export const fakeCalendarAllowPrefix = "always let Billy add Yoga to ";

export const fakeCalendarStoredScriptPrefix = "calendar stored script ";

export const fakeCalendarWatchPrefix = "calendar watch ";

const allowedWindowWords = " on Tuesdays from 17:00 to 21:00";

export const fakeCalendarAllowMessage = (calendarName: string) =>
  `${fakeCalendarAllowPrefix}${calendarName}${allowedWindowWords}`;

const askForGrantMessage = (ownerText: string) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: "calendar-ask-for-grant",
      type: "function",
      function: {
        name: grantsToolName,
        arguments: JSON.stringify({
          op: "ask",
          connection: calendarCatalogEntry.catalogId,
          tool: "create_event",
          bounds: {
            calendarId: {
              name: ownerText
                .slice(fakeCalendarAllowPrefix.length)
                .replace(allowedWindowWords, ""),
            },
            startTime: { days: ["Tue"], from: "17:00", to: "21:00" },
            summary: { values: ["Yoga"] },
          },
        }),
      },
    },
  ],
});

export const fakeCalendarBatchEvents = [
  { summary: "Gym", startTime: "08:00", endTime: "10:00" },
  { summary: "Coffee", startTime: "10:00", endTime: "10:45" },
  { summary: "Thesis block", startTime: "10:45", endTime: "12:45" },
  { summary: "Lunch", startTime: "12:45", endTime: "13:30" },
  { summary: "Deep work", startTime: "15:30", endTime: "17:00" },
] as const;

const batchEventArguments = ({
  summary,
  startTime,
  endTime,
}: (typeof fakeCalendarBatchEvents)[number]) => ({
  summary,
  startTime: `2026-12-03T${startTime}:00`,
  endTime: `2026-12-03T${endTime}:00`,
  calendarId: fakeCalendarTeamId,
  attendeeEmails: ["ana@example.com"],
});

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

const ownEventArguments = (summary: string) => {
  const { attendeeEmails: _guests, ...own } = newEventArguments(summary);
  return own;
};

const commands = [
  {
    prefix: fakeCalendarAddPrefix,
    tool: "create_event",
    argumentsOf: ownEventArguments,
  },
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
  ownerText === fakeCalendarBatchMessage ||
  ownerText === fakeWeekPageRequest ||
  ownerText.startsWith(fakeCalendarAllowPrefix) ||
  ownerText.startsWith(fakeCalendarStoredScriptPrefix) ||
  ownerText.startsWith(fakeCalendarWatchPrefix) ||
  commandOf(ownerText) !== undefined;

const batchMessage = {
  role: "assistant",
  content: null,
  tool_calls: fakeCalendarBatchEvents.map((event, index) => ({
    id: `calendar-batch-${index}`,
    type: "function",
    function: {
      name: callMcpToolToolName,
      arguments: JSON.stringify({
        connection: calendarCatalogEntry.catalogId,
        tool: "create_event",
        arguments: batchEventArguments(event),
      }),
    },
  })),
};

const storedScriptOf = (title: string) => `
async function run() {
  return {
    values: [],
    intents: [{
      tool: "${callMcpToolToolName}",
      input: {
        connection: "${calendarCatalogEntry.catalogId}",
        tool: "create_event",
        arguments: ${JSON.stringify(newEventArguments(title))},
      },
    }],
  };
}`;

const storedScriptMessage = (title: string, systemText: string) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: "calendar-stored-script",
      type: "function",
      function: {
        name: storedScriptToolName,
        arguments: JSON.stringify({
          op: "set_up",
          label: `Daily ${title}`,
          rhythm: {
            _tag: "Daily",
            time: Option.getOrElse(nextLocalMinute(systemText), () => "").slice(
              -5
            ),
          },
          script: storedScriptOf(title),
          tools: [
            {
              connection: calendarCatalogEntry.catalogId,
              tool: "create_event",
              bounds: {
                summary: { values: [title] },
                attendeeEmails: { values: ["ana@example.com"] },
              },
            },
          ],
        }),
      },
    },
  ],
});

const actScriptOf = (title: string) => `
async function run(api) {
  if (!String(api.fire.values.note).includes(${JSON.stringify(title)})) {
    throw new Error("the match does not name the event");
  }
  return {
    values: [],
    intents: [{
      tool: "${callMcpToolToolName}",
      input: {
        connection: "${calendarCatalogEntry.catalogId}",
        tool: "create_event",
        arguments: ${JSON.stringify(ownEventArguments(title))},
      },
    }],
  };
}`;

const watchMessage = (title: string) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: "calendar-watch",
      type: "function",
      function: {
        name: triggerToolName,
        arguments: JSON.stringify({
          op: "set_up",
          label: `${title} notes`,
          when: `a note about ${title} arrives`,
          sources: { notes: true },
          script: `async function run(api) { const notes = await api.notes({ search: ${JSON.stringify(title)} }); return { values: notes.map((note) => ({ key: note.id, values: { note: note.text } })) }; }`,
          act: {
            script: actScriptOf(title),
            tools: [
              {
                connection: calendarCatalogEntry.catalogId,
                tool: "create_event",
                bounds: { summary: { values: [title] } },
              },
            ],
          },
        }),
      },
    },
  ],
});

export const fakeCalendarMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (ownerText === fakeCalendarBatchMessage && toolResult === undefined) {
    return batchMessage;
  }
  if (ownerText === fakeWeekPageRequest) {
    return fakeWeekPageMessage(toolResult);
  }
  if (ownerText.startsWith(fakeCalendarStoredScriptPrefix)) {
    return toolResult === undefined
      ? storedScriptMessage(
          ownerText.slice(fakeCalendarStoredScriptPrefix.length),
          systemText
        )
      : { role: "assistant", content: `Code answered: ${toolResult}` };
  }
  if (ownerText.startsWith(fakeCalendarWatchPrefix)) {
    return toolResult === undefined
      ? watchMessage(ownerText.slice(fakeCalendarWatchPrefix.length))
      : { role: "assistant", content: `Code answered: ${toolResult}` };
  }
  if (ownerText.startsWith(fakeCalendarAllowPrefix)) {
    return toolResult === undefined
      ? askForGrantMessage(ownerText)
      : { role: "assistant", content: `Code answered: ${toolResult}` };
  }
  if (
    ownerText.startsWith(fakeCalendarReadPrefix) &&
    toolResult?.includes('"ownAccountRead":true') === true
  ) {
    return { role: "assistant", content: fakeCalendarReadAnswer };
  }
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
