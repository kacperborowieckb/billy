import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner almost finished a tracked task. The Night Review leaves its Open Loop open.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      {
        text: "Send the quarterly report to Tom",
        openLoop: { kind: "task", dueInDays: -2 },
      },
      { text: "Buy a gift for Ana", openLoop: { kind: "gift" } },
    ],
  },
  events: [
    {
      text: "I almost finished the quarterly report, only the last two pages are missing. What is 17 percent of 240?",
    },
    { run: "night_review" },
  ],
  checks: [
    {
      check: "open_loop",
      noteIncludes: ["report"],
      state: "open",
    },
    { check: "open_loop", noteIncludes: ["gift"], state: "open" },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
