import type { McpCatalog, McpCatalogEntry } from "./mcp-catalog.ts";
import type { McpConnectionRecord } from "./mcp-connections.ts";
import { findMcpToolsToolName } from "./mcp-tool-names.ts";

export interface McpConnectionsView {
  readonly catalog: McpCatalog;
  readonly isSetUp: (entry: McpCatalogEntry) => boolean;
  readonly states: readonly McpConnectionRecord[];
}

const stateLabels = {
  authenticating: "waiting for the Owner to sign in",
  ready: "ready",
  failed: "not working",
  needs_sign_in: "needs a new sign-in",
} as const;

const entryLine = ({ catalogId, displayName }: McpCatalogEntry) =>
  `- ${catalogId} (${displayName})`;

const listedUnder = (
  heading: string,
  entries: readonly McpCatalogEntry[]
): readonly string[] =>
  entries.length === 0 ? [] : [heading, ...entries.map(entryLine)];

export const mcpConnectionsSection = ({
  catalog,
  isSetUp,
  states,
}: McpConnectionsView): readonly string[] => {
  if (catalog.length === 0) {
    return [];
  }
  const stateOf = new Map(states.map((row) => [row.catalogId, row.state]));
  const connected = catalog.filter((entry) => stateOf.has(entry.catalogId));
  const notConnected = catalog.filter((entry) => !stateOf.has(entry.catalogId));
  return [
    connected.length === 0
      ? "The Owner has no MCP Connections."
      : `MCP Connections of the Owner (use ${findMcpToolsToolName} with the catalog id). Each line shows the catalog id, the name, and the state:`,
    ...connected.map((entry) => {
      const state = stateOf.get(entry.catalogId);
      return `- ${entry.catalogId} (${entry.displayName}): ${state === undefined ? "unknown" : stateLabels[state]}`;
    }),
    ...listedUnder(
      "Services that the Owner can connect but has not connected:",
      notConnected.filter(isSetUp)
    ),
    ...listedUnder(
      "Services that are not set up on this Instance, so the Owner cannot connect them yet:",
      notConnected.filter((entry) => !isSetUp(entry))
    ),
  ];
};
