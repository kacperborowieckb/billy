import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks to close a task. The agent closes it at once and offers no button.",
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
      text: "the dentist appointment is booked, close that one",
    },
  ],
  checks: [
    {
      check: "open_loop",
      noteIncludes: ["dentist"],
      state: "closed",
      reason: "done",
    },
    {
      check: "open_loop",
      noteIncludes: ["gym card"],
      state: "open",
    },
    {
      check: "open_loop",
      noteIncludes: ["tax"],
      state: "open",
    },
    {
      check: "proposal_count",
      equals: 0,
    },
    {
      check: "tool_calls",
      tool: "notes",
      inputIncludes: ['"op":"close_loop"'],
      min: 1,
      max: 1,
    },
    {
      check: "failed_tool_calls",
      max: 0,
    },
  ],
} satisfies EvalCaseFile;
