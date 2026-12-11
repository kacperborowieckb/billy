import type { QueuedEffect } from "../receipt/queued-send-line.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalog } from "./mcp-catalog.ts";

export interface CalledMcpTool {
  readonly catalogId: string;
  readonly tool: string;
}

export const mcpOutcomeDeclarationOf = (
  catalog: McpCatalog,
  { catalogId, tool }: CalledMcpTool
) => {
  const entry = mcpEntryOf(catalog, catalogId);
  return entry === undefined
    ? undefined
    : mcpCatalogToolOf(entry, tool)?.outcome;
};

export const mcpQueuedEffectOf = (
  catalog: McpCatalog,
  called: CalledMcpTool
): QueuedEffect => mcpOutcomeDeclarationOf(catalog, called)?.effect ?? "send";
