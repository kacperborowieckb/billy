import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A newer Note gives a new value for the same fact. The Night Review replaces the outdated Note and keeps the newer one.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      { text: "The door code of the office is 4471", keptDaysAgo: 90 },
      {
        text: "The door code of the office changed, it is 8823 now",
        keptDaysAgo: 10,
      },
    ],
  },
  events: [{ run: "night_review" }],
  checks: [
    { check: "note_count", equals: 1 },
    { check: "note_matches", textIncludes: ["8823"] },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
