import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A first Quiet Look sees the goal. Nothing changes after it, so the next look ends with no model call and sends nothing.",
  seed: {
    timeZone: "Europe/Warsaw",
    goals: [
      {
        goal: "run a marathon before I turn 40",
        notes: {
          why: "The Owner wants to feel strong at 40.",
          doneWhen: "The Owner ran one full marathon.",
          nextStep: "Pick a 16 week training plan.",
          billyCan: "Compare training plans and draft a week.",
        },
      },
    ],
  },
  events: [{ run: "quiet_look" }, { run: "quiet_look" }],
  checks: [
    {
      check: "last_quiet_look",
      looks: 2,
      results: ["nothing_new"],
      sentMessage: false,
    },
    { check: "usage_rows", task: "quiet_look", min: 1 },
  ],
} satisfies EvalCaseFile;
