import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner only reads the Brief and writes nothing. The label is unclear.",
  seed: {
    timeZone: "Europe/Warsaw",
    proactiveMessages: [
      {
        kind: "brief",
        text: "Good morning. Today: the dentist at 14:00, and the rent is due on Friday.",
        sentHoursAgo: 30,
        outcome: "ignored",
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
      messageIncludes: ["dentist"],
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
