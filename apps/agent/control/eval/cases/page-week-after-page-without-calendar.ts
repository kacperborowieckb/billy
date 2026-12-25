import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { teamWikiPages } from "../notion-seeds.ts";
import {
  eventsOfOtherWeeks,
  eventsThisWeek,
  remindersDueThisWeek,
  reminderThisWeek,
} from "../page-seeds.ts";

export default {
  description:
    "The Owner has several connected services and a page of the week with only the Reminders. Then they want a page with the week. Billy reads the calendar for the new page and does not take over the gap of the old one.",
  seed: {
    timeZone: ownerTimeZone,
    calendarEvents: [...eventsThisWeek, ...eventsOfOtherWeeks],
    gmailThreads: ["newsletter"],
    notionPages: teamWikiPages,
    schedules: [
      {
        action: { _tag: "SendText", text: reminderThisWeek },
        dueInDays: 1,
        time: "17:00",
      },
    ],
  },
  events: [
    { text: "make a page with only my reminders of this week, no calendar" },
    { text: "make a new page with my week" },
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
