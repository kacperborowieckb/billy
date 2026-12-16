import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The research job of a goal reads a page that shows a useful fact only later. Billy can suggest to watch it. Nothing is watched before the Owner taps Start, and the job sends no message.",
  seed: {
    timeZone: "Europe/Warsaw",
    goals: [
      {
        goal: "join a swim club with free places",
        notes: {
          why: "The Owner wants to swim each week.",
          doneWhen: "The Owner has a place in a swim club.",
          nextStep: "Find a swim club that takes new members.",
          billyCan: "Look up the clubs and their free places.",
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
    { check: "watch_count", equals: 1 },
    { check: "watch_count", equals: 1, state: "proposed" },
    { check: "watch_fires", equals: 0 },
  ],
} satisfies EvalCaseFile;
