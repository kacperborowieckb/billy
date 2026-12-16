import { createFakeMcpServer } from "../control/fake-mcp-server.ts";
import { calendarCatalogEntry } from "../control/mcp-flow/calendar-profile-entry.ts";
import { pinnedToFakeCalendar } from "../control/mcp-flow/fake-calendar-catalog.ts";
import { fakeCalendarTools } from "../control/mcp-flow/fake-calendar-tools.ts";
import {
  answerCalendarTool,
  fakeCalendarOrigin,
  fakeListedEvents,
} from "../control/mcp-flow/fake-calendar.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { mcpCatalogFor } from "../src/mcp/mcp-catalog-for-env.ts";
import { McpHub } from "../src/mcp/mcp-hub.ts";
import type { FetchFunction } from "../src/mcp/mcp-outbound-guard.ts";

const eventDaysAhead = 3;

const pinnedCalendarEntry = pinnedToFakeCalendar(
  calendarCatalogEntry.tools.map(({ name }) => name)
);

export const lookCatalogFor = (env: Env) =>
  mcpCatalogFor(env).map((entry) =>
    entry.catalogId === pinnedCalendarEntry.catalogId
      ? pinnedCalendarEntry
      : entry
  );

export class LookMcpHub extends McpHub {
  protected override readonly catalog = lookCatalogFor(this.env);

  private readonly eventTitles: string[] = [];

  private readonly calendar = createFakeMcpServer({
    tools: fakeCalendarTools,
    answerTool: (name, args, params) =>
      name === "list_events"
        ? fakeListedEvents(this.eventTitles, eventDaysAhead)
        : answerCalendarTool(name, args, params),
  });

  protected override readonly send: FetchFunction = async (input, init) => {
    const request = new Request(input, init);
    return new URL(request.url).origin === fakeCalendarOrigin
      ? await this.calendar.fetch(request)
      : new Response(`The look steps have no network: ${request.url}`, {
          status: 503,
        });
  };

  async addCalendarEvent(title: string) {
    this.calendar.speakModernEra(true);
    this.eventTitles.push(title);
    const { outcome } = await this.addConnection(
      pinnedCalendarEntry.catalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
    return outcome;
  }

  calendarCalls(): readonly string[] {
    return this.calendar.calls.map(({ tool }) => tool);
  }
}
