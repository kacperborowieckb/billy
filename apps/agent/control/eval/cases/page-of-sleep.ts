import { ownerTimeZone, sleepTracker } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks for a page of a Tracker. Billy makes it, sees its picture, and stores it. The look does not refuse a good page again and again.",
  seed: { timeZone: ownerTimeZone, trackers: [sleepTracker] },
  events: [
    {
      text: "make me a page with my sleep: the average, and how long I slept each night",
    },
  ],
  checks: [
    { check: "usage_rows", task: "page_look", min: 1, max: 3 },
    {
      check: "tool_output_includes",
      tool: "billy_pages",
      textIncludes: ['"stored"'],
    },
    {
      check: "reply_judged",
      rubric: [
        "The reply says in a short sentence what the page shows. It has no link.",
        "It does not say that the page failed.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
