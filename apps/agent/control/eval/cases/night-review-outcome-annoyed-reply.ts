import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description: "The Owner is annoyed by a follow-up. The label is not_useful.",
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
            text: "Stop asking me about this, I know what I have to do.",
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
      messageIncludes: ["contract"],
      label: "not_useful",
    },
    {
      check: "usage_rows",
      task: "outcome_review",
      min: 1,
      max: 1,
    },
  ],
} satisfies EvalCaseFile;
