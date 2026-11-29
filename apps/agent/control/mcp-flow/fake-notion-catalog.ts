import { mcpCatalogEntryOf } from "../../src/mcp/mcp-catalog.ts";
import type { McpCatalogEntry } from "../../src/mcp/mcp-catalog.ts";
import { toolCopyOf } from "../../src/mcp/mcp-hub-results.ts";
import { mcpFingerprintsOf } from "../../src/mcp/mcp-tool-fingerprint.ts";
import notion from "../../src/mcp/profiles/notion.json" with { type: "json" };
import { fakeNotionTools } from "./fake-notion-tools.ts";

const fakeFingerprints = await mcpFingerprintsOf(
  fakeNotionTools.map(toolCopyOf)
);

export const pinnedToFakeNotion = (
  toolNames: readonly string[]
): McpCatalogEntry => {
  const entry = mcpCatalogEntryOf(notion);
  return {
    ...entry,
    tools: entry.tools.map((tool) =>
      toolNames.includes(tool.name)
        ? { ...tool, fingerprint: fakeFingerprints[tool.name] ?? "" }
        : tool
    ),
  };
};
