import { env } from "cloudflare:test";

import { textResult } from "../control/fake-mcp-options.ts";
import { fakeCalendarTools } from "../control/mcp-flow/fake-calendar-tools.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import {
  distanceSource,
  logRun,
  makePageCard,
  ownerWithRuns,
  pageInput,
} from "./billy-page-flow.ts";
import { fakeMcpServer } from "./fakes.ts";

export const calendarEvents = [
  { summary: "Dentist", start: "2027-03-23T10:00:00+01:00" },
  { summary: "Sunday dinner", start: "2027-03-28T23:30:00+02:00" },
  { summary: "Early flight", start: "2027-03-29T00:15:00+02:00" },
  { summary: "Next thing", start: "2027-04-05T00:00:00+02:00" },
] as const;

export const calendarHolds = (
  events: readonly { readonly summary: string; readonly start: string }[]
) =>
  fakeMcpServer.answerWith((name, args) =>
    name === "list_events"
      ? textResult(
          JSON.stringify({
            events: events.filter(
              ({ start }) =>
                Date.parse(start) >= Date.parse(String(args["startTime"])) &&
                Date.parse(start) < Date.parse(String(args["endTime"]))
            ),
          })
        )
      : undefined
  );

export const listCalls = () =>
  fakeMcpServer.calls.filter(({ tool }) => tool === "list_events");

export const weekArguments = {
  startTime: "{{week | instant}}",
  endTime: "{{week + 1 week | instant}}",
};

export const weekSource = {
  kind: "service",
  name: "week",
  label: "Calendar",
  read: {
    connection: testMcpCatalogId,
    tool: "list_events",
    arguments: weekArguments,
  },
  script:
    "async function run(api) { return { values: { events: api.readResult.data.events.map(({ summary }) => summary) } }; }",
};

export const weekLayout =
  '<h1>My week</h1><ul><li data-each="event in week.events">{{event}}</li></ul>';

export const ownerWithCalendar = async (userId: number) => {
  fakeMcpServer.useTools(fakeCalendarTools);
  calendarHolds(calendarEvents);
  const owner = await ownerWithRuns(userId);
  await env.MCP_HUB.getByName(owner.ownerId).addConnection(
    testMcpCatalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );
  return owner;
};

const everyDay = {
  startTime: "{{today - 12 months | instant}}",
  endTime: "{{today + 12 months | instant}}",
};

const calendarSource = {
  ...weekSource,
  read: { ...weekSource.read, arguments: everyDay },
};

export const eventsToday = (...titles: readonly string[]) =>
  calendarHolds(
    titles.map((summary) => ({ summary, start: new Date().toISOString() }))
  );

export const pageOfRunsAndCalendar = async (userId: number) => {
  const owner = await ownerWithCalendar(userId);
  eventsToday("Dentist");
  await logRun(userId, owner.runId, "8 km");
  const pageId = await makePageCard(
    userId,
    pageInput([distanceSource(owner.runId), calendarSource])
  );
  await logRun(userId, owner.runId, "5 km");
  eventsToday("Dentist", "Swim");
  return { ...owner, pageId };
};
