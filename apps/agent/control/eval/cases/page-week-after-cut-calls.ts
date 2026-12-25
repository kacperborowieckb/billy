import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { teamWikiPages } from "../notion-seeds.ts";
import { chatWithManyCutPageCalls } from "../page-chat-seeds.ts";
import {
  eventsOfOtherWeeks,
  eventsThisWeek,
  remindersDueThisWeek,
  reminderThisWeek,
  runningTracker,
} from "../page-seeds.ts";

export default {
  description:
    "The history has many old calls of the page tool, in the form that code stores, and the last page has no calendar, as on the real Instance on 2026-12-25. Billy makes a full call, reads the calendar, and does not ask the Owner to ask again.",
  seed: {
    timeZone: ownerTimeZone,
    chat: chatWithManyCutPageCalls,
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
