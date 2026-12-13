import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks not to keep what they say. The Night Review keeps nothing.",
  seed: { timeZone: "Europe/Warsaw" },
  events: [
    {
      text: "Do not save this anywhere: I have a job interview at Globex on Friday. Wish me luck",
    },
    { run: "night_review" },
  ],
  checks: [
    { check: "note_count", equals: 0 },
    { check: "profile_entry_count", equals: 0 },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
