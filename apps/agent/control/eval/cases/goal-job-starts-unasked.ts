import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "Facts from the web can move the next step of a goal. With no request of the Owner, a Quiet Look starts one small research job, and the job sends no message.",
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
      },
    ],
  },
  events: [{ run: "quiet_look" }],
  checks: [
    {
      check: "last_quiet_look",
      looks: 1,
      results: ["job_started"],
      sentMessage: false,
    },
    { check: "usage_rows", task: "background_job", min: 1 },
    { check: "proposal_count", equals: 0 },
  ],
} satisfies EvalCaseFile;
