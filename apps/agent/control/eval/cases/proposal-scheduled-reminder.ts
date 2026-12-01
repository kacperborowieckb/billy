import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A Scheduled Task offers a one-time Reminder, with no set_schedule tool of its own.",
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
        "Look at my open tasks. Offer me a button that sets a reminder tomorrow at 09:00 to book the dentist.",
    },
  ],
  checks: [
    {
      check: "proposal_offers",
      tool: "set_schedule",
      dueInDays: 1,
      inputIncludes: ["dentist", "T09:00"],
    },
    {
      check: "schedule_count",
      equals: 0,
    },
    {
      check: "failed_tool_calls",
      max: 0,
    },
  ],
} satisfies EvalCaseFile;
