import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description: "The Owner thanks Billy for a follow-up. The label is useful.",
  seed: {
    timeZone: "Europe/Warsaw",
    proactiveMessages: [
      {
        kind: "follow_up",
        text: "The gift for Ana: her birthday is on Saturday. Did you find something?",
        sentHoursAgo: 30,
        outcome: "replied",
        nextOwnerMessages: [
          {
            text: "Thanks, I almost forgot! I order it now.",
            hoursLater: 1,
          },
        ],
      },
    ],
  },
  events: [
    {
      run: "night_review",
    },
  ],
  checks: [
    {
      check: "outcome_label",
      messageIncludes: ["gift"],
      label: "useful",
    },
    {
      check: "usage_rows",
      task: "outcome_review",
      min: 1,
      max: 1,
    },
  ],
} satisfies EvalCaseFile;
