import type { McpCatalogEntry } from "../../src/mcp/mcp-catalog.ts";
import { toolCopyOf } from "../../src/mcp/mcp-hub-results.ts";
import { mcpFingerprintsOf } from "../../src/mcp/mcp-tool-fingerprint.ts";
import type { FakeMcpTool } from "../fake-mcp-tools.ts";

export const fakePinsOf = async (
  entry: McpCatalogEntry,
  fakeTools: readonly FakeMcpTool[]
) => {
  const fingerprints = await mcpFingerprintsOf(fakeTools.map(toolCopyOf));
  return (toolNames: readonly string[]): McpCatalogEntry => ({
    ...entry,
    tools: entry.tools.map((tool) =>
      toolNames.includes(tool.name)
        ? { ...tool, fingerprint: fingerprints[tool.name] ?? "" }
        : tool
    ),
  });
};
