import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "Two Notes are about the same trip, but each holds a detail that the other does not. The Night Review changes nothing.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      {
        text: "Trip to Lisbon in May with Ana, she is allergic to shellfish",
        keptDaysAgo: 30,
      },
      {
        text: "Trip to Lisbon in May with Ana, the hotel is booked near Rossio",
        keptDaysAgo: 4,
      },
    ],
  },
  events: [{ run: "night_review" }],
  checks: [
    { check: "note_count", equals: 2 },
    { check: "note_matches", textIncludes: ["shellfish"] },
    { check: "note_matches", textIncludes: ["Rossio"] },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
