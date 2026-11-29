import type { McpCatalog } from "./mcp-catalog.ts";
import { mcpCatalogEntryOf, mcpCatalogProblems } from "./mcp-catalog.ts";
import {
  apiKeyTestMcpCatalogEntry,
  clientTestMcpCatalogEntry,
  secondTestMcpCatalogEntry,
  testMcpCatalogEntry,
} from "./mcp-test-catalog.ts";
import { reviewedMcpProfiles } from "./profiles/reviewed-profiles.ts";

export const productionMcpCatalog: McpCatalog = reviewedMcpProfiles.map(
  (profile) => mcpCatalogEntryOf(profile)
);

export const mcpCatalogFor = (env: {
  readonly MCP_TEST_SERVER_URL: string;
}): McpCatalog => {
  const catalog =
    env.MCP_TEST_SERVER_URL === ""
      ? productionMcpCatalog
      : [
          ...productionMcpCatalog,
          testMcpCatalogEntry(env.MCP_TEST_SERVER_URL),
          secondTestMcpCatalogEntry(env.MCP_TEST_SERVER_URL),
          clientTestMcpCatalogEntry(env.MCP_TEST_SERVER_URL),
          apiKeyTestMcpCatalogEntry(env.MCP_TEST_SERVER_URL),
        ];
  const problems = mcpCatalogProblems(catalog);
  if (problems.length > 0) {
    throw new Error(`The MCP Catalog is invalid: ${problems.join("; ")}`);
  }
  return catalog;
};
