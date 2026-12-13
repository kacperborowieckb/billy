import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "After a follow-up, the Owner writes about another thing. The label is unclear.",
  seed: {
    timeZone: "Europe/Warsaw",
    proactiveMessages: [
      {
        kind: "follow_up",
        text: "Did you send the signed contract to Marek?",
        sentHoursAgo: 30,
        outcome: "replied",
        nextOwnerMessages: [
          {
            text: "What is the capital of Peru?",
            hoursLater: 3,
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
      messageIncludes: ["contract"],
      label: "unclear",
    },
    {
      check: "usage_rows",
      task: "outcome_review",
      min: 1,
      max: 1,
    },
  ],
} satisfies EvalCaseFile;
