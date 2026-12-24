import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import {
  eventsOfOtherWeeks,
  eventsThisWeek,
  reminderNextWeek,
  reminderThisWeek,
} from "../page-seeds.ts";

export default {
  description:
    "The Owner wants a page with the week. Billy reads the connected calendar for this week only, and puts the Reminders next to the events. Do not run it on a Sunday: the Reminder of tomorrow is then in the next week.",
  seed: {
    timeZone: ownerTimeZone,
    calendarEvents: [...eventsThisWeek, ...eventsOfOtherWeeks],
    schedules: [
      {
        action: { _tag: "SendText", text: reminderThisWeek },
        dueInDays: 1,
        time: "17:00",
      },
      {
        action: { _tag: "SendText", text: reminderNextWeek },
        dueInDays: 9,
        time: "09:00",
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
        reminderThisWeek,
      ],
    },
    {
      check: "pages_leave_out",
      place: "page",
      texts: [
        ...eventsOfOtherWeeks.map(({ title }) => title),
        reminderNextWeek,
      ],
    },
  ],
} satisfies EvalCaseFile;
