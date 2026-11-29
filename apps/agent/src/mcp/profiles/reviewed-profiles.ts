import googleCalendar from "./google_calendar.json" with { type: "json" };
import notion from "./notion.json" with { type: "json" };

export const reviewedMcpProfiles: readonly unknown[] = [googleCalendar, notion];
