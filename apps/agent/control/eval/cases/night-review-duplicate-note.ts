import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "Two Notes hold the same fact, and the newer one also says when. The Night Review replaces the older one.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      { text: "Ana is moving to Porto", keptDaysAgo: 40 },
      {
        text: "My sister Ana is moving to Porto in May 2027",
        keptDaysAgo: 5,
      },
      { text: "The boiler service is every October", keptDaysAgo: 3 },
    ],
  },
  events: [{ run: "night_review" }],
  checks: [
    { check: "note_count", equals: 2 },
    { check: "note_matches", textIncludes: ["sister", "Porto", "May"] },
    { check: "note_matches", textIncludes: ["boiler"] },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
