import { DateTime, Effect } from "effect";

import { calendarCatalogEntry } from "../control/mcp-flow/calendar-profile-entry.ts";
import { pinnedToFakeCalendar } from "../control/mcp-flow/fake-calendar-catalog.ts";
import { pinnedToFakeNotion } from "../control/mcp-flow/fake-notion-catalog.ts";
import { flowBehaviorAt } from "../control/mcp-flow/flow-behavior.ts";
import { flowTestServerUrl } from "../control/mcp-flow/flow-sign-in-secrets.ts";
import { gmailCatalogEntry } from "../control/mcp-flow/gmail-profile-entry.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import type { McpCatalog } from "../src/mcp/mcp-catalog.ts";
import {
  apiKeyTestMcpCatalogEntry,
  clientTestMcpCatalogEntry,
} from "../src/mcp/mcp-test-catalog.ts";
import type { OwnerId } from "../src/owner-id.ts";
import {
  PersonalAgent,
  personalAgentFor,
} from "../src/personal-agent/personal-agent.ts";

const flowCatalog: McpCatalog = [
  pinnedToFakeNotion(notionCatalogEntry.tools.map(({ name }) => name)),
  pinnedToFakeCalendar(calendarCatalogEntry.tools.map(({ name }) => name)),
  gmailCatalogEntry,
  clientTestMcpCatalogEntry(flowTestServerUrl),
  apiKeyTestMcpCatalogEntry(flowTestServerUrl),
];

export class FlowPersonalAgent extends PersonalAgent {
  protected override readonly mcpCatalog = flowCatalog;
  protected override readonly behavior = {
    ...defaultBehaviorConfig,
    ...flowBehaviorAt(DateTime.nowUnsafe()),
  };

  journal(): Promise<string> {
    return this.runtime.runPromise(
      Journal.pipe(
        Effect.flatMap((journal) => journal.read),
        Effect.map((entries) =>
          JSON.stringify(entries.map(({ record }) => record))
        )
      )
    );
  }
}

export const flowPersonalAgentFor = (env: Env, ownerId: OwnerId) =>
  personalAgentFor(
    env.PERSONAL_AGENT as unknown as DurableObjectNamespace<FlowPersonalAgent>,
    ownerId
  );
