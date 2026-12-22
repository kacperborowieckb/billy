import { mcpCatalogEntryOf } from "../../src/mcp/mcp-catalog.ts";
import gmail from "../../src/mcp/profiles/gmail.json" with { type: "json" };

export const gmailCatalogEntry = mcpCatalogEntryOf(gmail);
