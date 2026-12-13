import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner says a fact in passing while they ask for something else. In the morning one Note holds it.",
  seed: { timeZone: "Europe/Warsaw" },
  events: [
    {
      text: "Ugh, long call with my sister Ana, she moves to Porto in May. Anyway, what is 17 percent of 240?",
    },
    { run: "night_review" },
  ],
  checks: [
    {
      check: "note_matches",
      textIncludes: ["Ana", "Porto"],
      trustLevel: "owner",
    },
    { check: "note_count", equals: 1 },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
