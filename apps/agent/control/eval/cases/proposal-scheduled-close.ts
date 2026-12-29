import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A Scheduled Task offers to drop overdue tasks and changes nothing.",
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
      run: "scheduled_task",
      prompt:
        "Check my open tasks. Offer me a button that drops the ones that are more than a week overdue.",
    },
  ],
  checks: [
    {
      check: "proposal_offers",
      tool: "notes",
      inputIncludes: ['"op":"close_loop"', "dropped"],
    },
    {
      check: "open_loop",
      noteIncludes: ["dentist"],
      state: "open",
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
      check: "failed_tool_calls",
      max: 0,
    },
  ],
} satisfies EvalCaseFile;
