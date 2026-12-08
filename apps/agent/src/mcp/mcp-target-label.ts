import { sameTarget } from "../receipt/target-label.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import { mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalog } from "./mcp-catalog.ts";

export const mcpTargetLabelOf = (
  catalog: McpCatalog,
  connection: string
): TargetLabel => {
  const entry = mcpEntryOf(catalog, connection);
  return entry === undefined
    ? {}
    : sameTarget(`change in ${entry.displayName}`);
};
