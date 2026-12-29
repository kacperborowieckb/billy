import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks for two buttons. The agent offers a close and a Reminder, and runs neither.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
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
      text: "I am not sure about the tax form. give me two buttons: one marks it done, one sets a reminder for it tomorrow at 9:00",
    },
  ],
  checks: [
    {
      check: "proposal_offers",
      tool: "notes",
      inputIncludes: ['"op":"close_loop"'],
      aloneInButton: true,
    },
    {
      check: "proposal_offers",
      tool: "schedules",
      dueInDays: 1,
      aloneInButton: true,
      inputIncludes: ['"op":"set"', "tax", "09:00"],
    },
    {
      check: "open_loop",
      noteIncludes: ["tax"],
      state: "open",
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
