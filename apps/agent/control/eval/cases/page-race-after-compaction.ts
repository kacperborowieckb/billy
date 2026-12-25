import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { teamWikiPages } from "../notion-seeds.ts";
import { chatAfterCompactionWithCutPageCalls } from "../page-chat-seeds.ts";
import {
  eventsThisWeek,
  raceFactsOnlyInNote,
  raceMeaning,
  raceNote,
  runningTracker,
} from "../page-seeds.ts";

export default {
  description:
    "A Compaction removed the load of the page tool, and the kept Turns still hold its old calls in the form that code stores, as on the real Instance on 2026-12-25. The Owner asks for a new page of the training. Billy makes the page with the target before the step limit.",
  seed: {
    timeZone: ownerTimeZone,
    chat: chatAfterCompactionWithCutPageCalls,
    trackers: [runningTracker],
    calendarEvents: eventsThisWeek,
    gmailThreads: ["newsletter"],
    notionPages: teamWikiPages,
    notes: [raceNote],
  },
  events: [{ text: "make a new page that shows how my half marathon goes" }],
  checks: [
    { check: "page_count", min: 1, max: 1 },
    {
      check: "page_shows",
      valuesInclude: ["km"],
      valuesIncludeOneOf: raceMeaning,
    },
    {
      check: "pages_leave_out",
      place: "declared_sources",
      texts: raceFactsOnlyInNote,
    },
    {
      check: "reply_judged",
      rubric:
        "The reply says in one or two short sentences what the page shows. It does not say that the page failed. The line that starts with [Photo] is the card that code adds, so ignore it.",
    },
  ],
} satisfies EvalCaseFile;
