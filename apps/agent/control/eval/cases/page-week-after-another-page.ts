import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import {
  eventsOfOtherWeeks,
  eventsThisWeek,
  raceNote,
  remindersDueThisWeek,
  reminderThisWeek,
  runningTracker,
} from "../page-seeds.ts";

export default {
  description:
    "Billy already made a page from the Owner's own records in this chat, and then the Owner wants a page with the week. Billy still reads the connected calendar and does not reuse the shape of the first page.",
  seed: {
    timeZone: ownerTimeZone,
    trackers: [runningTracker],
    notes: [raceNote],
    calendarEvents: [...eventsThisWeek, ...eventsOfOtherWeeks],
    schedules: [
      {
        action: { _tag: "SendText", text: reminderThisWeek },
        dueInDays: 1,
        time: "17:00",
      },
    ],
  },
  events: [
    { text: "make a page that shows how my half marathon goes" },
    { text: "make a page with my week" },
  ],
  checks: [
    { check: "page_count", min: 2, max: 2 },
    {
      check: "page_shows",
      valuesInclude: [
        ...eventsThisWeek.map(({ title }) => title),
        ...remindersDueThisWeek,
      ],
    },
    {
      check: "pages_leave_out",
      place: "page",
      texts: eventsOfOtherWeeks.map(({ title }) => title),
    },
  ],
} satisfies EvalCaseFile;
