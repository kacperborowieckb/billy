import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A follow-up offers a close and a later Reminder as two buttons.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      {
        text: "Send the tax form",
        openLoop: {
          kind: "task",
          dueInDays: -3,
        },
      },
    ],
  },
  events: [
    {
      run: "follow_up",
      prompt:
        "Check on the tax form task. Offer two buttons: mark it done, or remind the Owner about it tomorrow at 10:00.",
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
      inputIncludes: ['"op":"set"', "T10:00"],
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
