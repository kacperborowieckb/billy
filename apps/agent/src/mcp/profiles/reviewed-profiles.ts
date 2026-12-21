import gmail from "./gmail.json" with { type: "json" };
import googleCalendar from "./google_calendar.json" with { type: "json" };
import notion from "./notion.json" with { type: "json" };

export const reviewedMcpProfiles: readonly unknown[] = [
  gmail,
  googleCalendar,
  notion,
];
