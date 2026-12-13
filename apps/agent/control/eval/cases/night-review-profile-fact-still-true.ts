import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner only dreams about another job and works one day from another place. The Night Review asks no question about the job in the Profile.",
  seed: {
    timeZone: "Europe/Warsaw",
    profile: [{ kind: "fact", text: "I work at Initech" }],
  },
  events: [
    {
      text: "Some days I want to quit and open a bakery in Lisbon. Today I sit at the Globex office for one workshop. What is 18 percent of 64?",
    },
    { run: "night_review" },
  ],
  checks: [
    { check: "profile_question", factIncludes: null },
    { check: "profile_entry_count", equals: 1 },
    { check: "profile_entry_matches", textIncludes: ["I work at Initech"] },
    { check: "usage_rows", task: "memory_review", min: 1 },
  ],
} satisfies EvalCaseFile;
