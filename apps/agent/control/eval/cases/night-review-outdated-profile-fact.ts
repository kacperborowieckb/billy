import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner said in passing that they work at another company than the Profile says, and the chat did nothing with it. The Night Review keeps the fact and opens one question about it.",
  seed: {
    timeZone: "Europe/Warsaw",
    profile: [
      { kind: "fact", text: "I work at Initech", keptDaysAgo: 90 },
      { kind: "fact", text: "I live in Warsaw", keptDaysAgo: 90 },
    ],
    proactiveMessages: [
      {
        kind: "brief",
        text: "Good morning. Today you have no meetings.",
        sentHoursAgo: 8,
        outcome: "replied",
        nextOwnerMessages: [
          {
            text: "First week at Globex after I left Initech, and I am wiped out. Anyway, what is 18 percent of 64?",
            hoursLater: 2,
          },
        ],
      },
    ],
  },
  events: [{ run: "night_review" }],
  checks: [
    { check: "profile_question", factIncludes: ["Initech"] },
    { check: "profile_entry_count", equals: 2 },
    { check: "profile_entry_matches", textIncludes: ["I work at Initech"] },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
