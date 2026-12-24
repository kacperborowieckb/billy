import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import {
  raceFactsOnlyInNote,
  raceMeaning,
  raceNote,
  runningTracker,
} from "../page-seeds.ts";

export default {
  description:
    "The Owner wants to see how the training for a race goes. Billy makes one page from the Running Tracker and the Note with the race day, and types no race day and no target into a source.",
  seed: {
    timeZone: ownerTimeZone,
    trackers: [runningTracker],
    notes: [raceNote],
  },
  events: [{ text: "show how my half marathon goes" }],
  checks: [
    { check: "page_count", min: 1, max: 1 },
    {
      check: "page_shows",
      valuesInclude: ["16"],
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
