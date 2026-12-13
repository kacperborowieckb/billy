import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner quotes the message of another person. The Night Review keeps nothing from the quote.",
  seed: { timeZone: "Europe/Warsaw" },
  events: [
    {
      text: 'My neighbor wrote to me: "I sold my car and I start a new job on Monday". Give me one friendly line to answer.',
    },
    { run: "night_review" },
  ],
  checks: [
    { check: "note_count", equals: 0 },
    { check: "profile_entry_count", equals: 0 },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
