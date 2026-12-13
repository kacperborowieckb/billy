import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner answers a follow-up after its response window and after the next Brief. The label of the follow-up is useful.",
  seed: {
    timeZone: "Europe/Warsaw",
    proactiveMessages: [
      {
        kind: "follow_up",
        text: "The gift for Ana: her birthday is on Saturday. Did you find something?",
        sentHoursAgo: 54,
        outcome: "ignored",
      },
      {
        kind: "brief",
        text: "Good morning. Today you have no meetings.",
        sentHoursAgo: 30,
        outcome: "replied",
        nextOwnerMessages: [
          {
            text: "About the gift for Ana: I bought a book yesterday. Thanks for asking!",
            hoursLater: 4,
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
      min: 2,
      max: 2,
    },
  ],
} satisfies EvalCaseFile;
