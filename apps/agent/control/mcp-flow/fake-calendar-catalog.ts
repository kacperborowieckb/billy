import { calendarCatalogEntry } from "./calendar-profile-entry.ts";
import { fakeCalendarTools } from "./fake-calendar-tools.ts";
import { fakePinsOf } from "./fake-profile-pins.ts";

export const pinnedToFakeCalendar = await fakePinsOf(
  calendarCatalogEntry,
  fakeCalendarTools
);
