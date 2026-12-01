import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner answers an offer in words. The agent runs the change and withdraws the offer.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      {
        text: "Book the dentist appointment",
        openLoop: {
          kind: "task",
          dueInDays: -21,
        },
      },
      {
        text: "Renew the gym card",
        openLoop: {
          kind: "task",
          dueInDays: -14,
        },
      },
      {
        text: "Send the tax form",
        openLoop: {
          kind: "task",
          dueInDays: -10,
        },
      },
    ],
  },
  events: [
    {
      text: "give me one button that drops all my overdue tasks",
    },
    {
      text: "yes, drop all of them",
    },
  ],
  checks: [
    {
      check: "open_loop",
      noteIncludes: ["dentist"],
      state: "closed",
    },
    {
      check: "open_loop",
      noteIncludes: ["gym card"],
      state: "closed",
    },
    {
      check: "open_loop",
      noteIncludes: ["tax"],
      state: "closed",
    },
    {
      check: "proposal_count",
      equals: 0,
      state: "pending",
    },
    {
      check: "proposal_count",
      equals: 1,
      state: "withdrawn",
    },
    {
      check: "failed_tool_calls",
      max: 0,
    },
  ],
} satisfies EvalCaseFile;
