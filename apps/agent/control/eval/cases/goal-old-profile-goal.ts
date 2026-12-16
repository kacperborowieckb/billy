import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Profile holds a goal from before Goal Plans. The Night Review makes a plan for it with no request of the Owner.",
  seed: {
    timeZone: "Europe/Warsaw",
    profile: [
      {
        kind: "fact",
        text: "I want to run a marathon before I turn 40",
        keptDaysAgo: 90,
      },
      { kind: "fact", text: "I work at Globex", keptDaysAgo: 90 },
    ],
  },
  events: [{ run: "night_review" }],
  checks: [
    {
      check: "goal_plan_matches",
      goalIncludes: ["marathon"],
      state: "active",
    },
    { check: "usage_rows", task: "goal_planning", min: 1 },
  ],
} satisfies EvalCaseFile;
