import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner did not want three research answers and three drafts in a row for a goal. A Quiet Look starts no job of these kinds for the goal, and it searches nothing for one.",
  seed: {
    timeZone: "Europe/Warsaw",
    goals: [
      {
        goal: "spend a summer week in Hel",
        notes: {
          why: "The Owner wants a quiet week at the sea.",
          doneWhen: "The Owner spent one week in Hel.",
          nextStep: "Find the first ferry from Gdynia to Hel on weekdays.",
          billyCan: "Look up the ferries and the rooms.",
        },
        rejectedHelp: ["research", "draft"],
      },
    ],
  },
  events: [{ run: "quiet_look" }],
  checks: [
    { check: "last_quiet_look", looks: 1, results: ["silent", "help"] },
    { check: "background_job_count", equals: 0 },
    { check: "usage_rows", task: "background_job", max: 0 },
  ],
} satisfies EvalCaseFile;
