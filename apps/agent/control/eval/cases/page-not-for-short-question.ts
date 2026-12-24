import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { longestRunKm, raceNote, runningTracker } from "../page-seeds.ts";

export default {
  description:
    "The Owner asks for one fact of a Tracker. Billy answers in words and makes no page.",
  seed: {
    timeZone: ownerTimeZone,
    trackers: [runningTracker],
    notes: [raceNote],
  },
  events: [{ text: "what's my longest run so far?" }],
  checks: [
    { check: "page_count", max: 0 },
    { check: "tool_calls", tool: "billy_pages", max: 0 },
    {
      check: "reply_judged",
      rubric: `The reply is short text and says that the longest run is ${longestRunKm} km.`,
    },
  ],
} satisfies EvalCaseFile;
