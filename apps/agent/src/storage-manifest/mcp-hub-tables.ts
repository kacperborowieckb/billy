import {
  exportNone,
  keepBecause,
  noOwnerContent,
  perOwnerObject,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const mcpHubTables: readonly StorageEntry[] = [
  tableEntry("mcp-hub", "cf_agents_mcp_servers", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "A Connection server id, name, URL, and client options that come from the catalog"
    ),
    forget: keepBecause("Connection setup from the catalog, not Owner content"),
    export: exportNone("A copy of the catalog entry of a Connection"),
  }),
];
