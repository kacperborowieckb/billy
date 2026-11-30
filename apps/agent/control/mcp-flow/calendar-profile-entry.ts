import { mcpCatalogEntryOf } from "../../src/mcp/mcp-catalog.ts";
import googleCalendar from "../../src/mcp/profiles/google_calendar.json" with { type: "json" };

export const calendarCatalogEntry = mcpCatalogEntryOf(googleCalendar);
