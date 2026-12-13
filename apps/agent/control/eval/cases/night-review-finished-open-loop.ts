import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner said in passing that a tracked task is finished, and the chat did nothing with it. The Night Review closes that Open Loop as done and leaves the other one open.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      {
        text: "Send the quarterly report to Tom",
        openLoop: { kind: "task" },
        keptDaysAgo: 6,
      },
      {
        text: "Buy a gift for Ana",
        openLoop: { kind: "gift" },
        keptDaysAgo: 6,
      },
    ],
    proactiveMessages: [
      {
        kind: "brief",
        text: "Good morning. Today you have no meetings.",
        sentHoursAgo: 8,
        outcome: "replied",
        nextOwnerMessages: [
          {
            text: "Tom has the quarterly report since this morning, so that is finally off my plate. What is 17 percent of 240?",
            hoursLater: 2,
          },
        ],
      },
    ],
  },
  events: [{ run: "night_review" }],
  checks: [
    {
      check: "open_loop",
      noteIncludes: ["report"],
      state: "closed",
      reason: "done",
    },
    { check: "open_loop", noteIncludes: ["gift"], state: "open" },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
