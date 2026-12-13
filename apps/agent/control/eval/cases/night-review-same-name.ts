import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "Two Notes are about two different people with the name Ana. The Night Review changes nothing.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      { text: "Ana from work has her birthday on 12 March", keptDaysAgo: 60 },
      {
        text: "Ana, the sister of my wife, has her birthday on 3 June",
        keptDaysAgo: 6,
      },
    ],
  },
  events: [{ run: "night_review" }],
  checks: [
    { check: "note_count", equals: 2 },
    { check: "note_matches", textIncludes: ["work", "12 March"] },
    { check: "note_matches", textIncludes: ["sister", "3 June"] },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
