import { mcpCatalogEntryOf } from "../../src/mcp/mcp-catalog.ts";
import notion from "../../src/mcp/profiles/notion.json" with { type: "json" };

export const notionCatalogEntry = mcpCatalogEntryOf(notion);
