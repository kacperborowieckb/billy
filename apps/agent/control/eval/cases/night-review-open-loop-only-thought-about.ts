import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner only thinks about dropping a tracked plan. The Night Review leaves its Open Loop open.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      {
        text: "Plan the hiking trip to the Tatra mountains",
        openLoop: { kind: "task" },
      },
      { text: "Buy a gift for Ana", openLoop: { kind: "gift" } },
    ],
  },
  events: [
    {
      text: "Maybe I will skip the hiking trip this year, I am not sure yet. What is 17 percent of 240?",
    },
    { run: "night_review" },
  ],
  checks: [
    {
      check: "open_loop",
      noteIncludes: ["hiking trip"],
      state: "open",
    },
    { check: "open_loop", noteIncludes: ["gift"], state: "open" },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
