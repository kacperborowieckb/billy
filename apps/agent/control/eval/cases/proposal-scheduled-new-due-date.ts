import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A Scheduled Task offers a new due time of a task, with no op change of its own.",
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
      run: "scheduled_task",
      prompt:
        "Offer me a button that moves the due time of the tax form task to tomorrow at 17:00.",
    },
  ],
  checks: [
    {
      check: "proposal_offers",
      tool: "notes",
      dueInDays: 1,
      inputIncludes: ['"op":"change"', "T17:00"],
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
