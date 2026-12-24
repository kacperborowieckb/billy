import { mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalog } from "./mcp-catalog.ts";

export const mcpTargetTextOf = (catalog: McpCatalog, connection: string) => {
  const entry = mcpEntryOf(catalog, connection);
  return entry === undefined ? undefined : `change in ${entry.displayName}`;
};
