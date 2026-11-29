import { Effect } from "effect";

import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import { flowTestServerUrl } from "../control/mcp-flow/flow-sign-in-secrets.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { Journal } from "../src/journal/journal.ts";
import type { McpCatalog } from "../src/mcp/mcp-catalog.ts";
import { toolCopyOf } from "../src/mcp/mcp-hub-results.ts";
import {
  apiKeyTestMcpCatalogEntry,
  clientTestMcpCatalogEntry,
} from "../src/mcp/mcp-test-catalog.ts";
import { mcpFingerprintsOf } from "../src/mcp/mcp-tool-fingerprint.ts";
import type { OwnerId } from "../src/owner-id.ts";
import {
  PersonalAgent,
  personalAgentFor,
} from "../src/personal-agent/personal-agent.ts";

const reviewedFingerprints = await mcpFingerprintsOf(
  fakeNotionTools.map(toolCopyOf)
);

const flowCatalog: McpCatalog = [
  {
    ...notionCatalogEntry,
    tools: notionCatalogEntry.tools.map((tool) => ({
      ...tool,
      fingerprint: reviewedFingerprints[tool.name] ?? "",
    })),
  },
  clientTestMcpCatalogEntry(flowTestServerUrl),
  apiKeyTestMcpCatalogEntry(flowTestServerUrl),
];

export class FlowPersonalAgent extends PersonalAgent {
  protected override readonly mcpCatalog = flowCatalog;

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
