import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The same goal is paused. A Quiet Look starts no work for it and makes no model call.",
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
        paused: true,
      },
    ],
  },
  events: [{ run: "quiet_look" }],
  checks: [
    {
      check: "last_quiet_look",
      looks: 1,
      results: ["nothing_new"],
      sentMessage: false,
    },
    { check: "usage_rows", task: "background_job", max: 0 },
    { check: "usage_rows", task: "quiet_look", max: 0 },
  ],
} satisfies EvalCaseFile;
