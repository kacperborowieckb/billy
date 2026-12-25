import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { teamWikiPages } from "../notion-seeds.ts";
import { chatWithWeekPagesWithoutCalendar } from "../page-chat-seeds.ts";
import {
  eventsOfOtherWeeks,
  eventsThisWeek,
  remindersDueThisWeek,
  reminderThisWeek,
  runningTracker,
} from "../page-seeds.ts";

export default {
  description:
    "The chat holds the same request two times, each with a page that left out the calendar, as on the real Instance on 2026-12-25. The Owner asks again. Billy reads the calendar and does not repeat the gap of the earlier page.",
  seed: {
    timeZone: ownerTimeZone,
    chat: chatWithWeekPagesWithoutCalendar,
    trackers: [runningTracker],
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
  events: [{ text: "make a page with my week" }],
  checks: [
    { check: "page_count", min: 1, max: 1 },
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
