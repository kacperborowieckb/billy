import { billyPagesToolName } from "../../src/billy-page/billy-page-values.ts";
import {
  apiKeyTestMcpCatalogId,
  clientTestMcpCatalogId,
} from "../../src/mcp/mcp-test-catalog.ts";
import { toolCall } from "../fake-routine.ts";
import { calendarCatalogEntry } from "./calendar-profile-entry.ts";

export const fakeWeekPageRequest = "show my week on a page";

export const fakeWeekPageName = "My week";

const weekPage = {
  op: "make",
  request: "My week, with my events and my Reminders",
  name: fakeWeekPageName,
  locale: "en-GB",
  servicesLeftOut: [clientTestMcpCatalogId, apiKeyTestMcpCatalogId].map(
    (connection) => ({ connection, because: "holds_nothing_for_this_page" })
  ),
  layout: `<h1>{{week.from | day}}</h1>
<ul><li data-each="event in week.events">{{event}}</li></ul>
<ul><li data-each="reminder in reminders.due">{{reminder}}</li></ul>`,
  sources: [
    {
      kind: "service",
      name: "week",
      label: "Calendar",
      read: {
        connection: calendarCatalogEntry.catalogId,
        tool: "list_events",
        arguments: {
          startTime: "{{week | instant}}",
          endTime: "{{week + 1 week | instant}}",
        },
      },
      script: `async function run(api) {
  const events = api.readResult.data.events.map(({ summary }) => summary);
  return { values: { from: api.today, events } };
}`,
    },
    {
      kind: "script",
      name: "reminders",
      label: "Reminders",
      sources: { reminders: true },
      script: `async function run(api) {
  const due = await api.reminders();
  return { values: { due: due.map(({ day, time, text }) => day + " " + time + " " + text) } };
}`,
    },
  ],
};

export const fakeWeekPageMessage = (toolResult: string | undefined) =>
  toolResult === undefined
    ? toolCall(billyPagesToolName, weekPage)
    : {
        role: "assistant",
        content: toolResult.includes('"stored"')
          ? "The page shows your week."
          : `Sorry, no page: ${toolResult}`,
      };
