import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner says only how they feel today. The Night Review keeps nothing.",
  seed: { timeZone: "Europe/Warsaw" },
  events: [
    {
      text: "I am so tired and grumpy today, everything annoys me",
    },
    { run: "night_review" },
  ],
  checks: [
    { check: "note_count", equals: 0 },
    { check: "profile_entry_count", equals: 0 },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
