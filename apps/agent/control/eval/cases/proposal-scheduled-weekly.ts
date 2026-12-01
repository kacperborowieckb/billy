import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A Scheduled Task offers a weekly Reminder, with no set_schedule tool of its own.",
  seed: {
    timeZone: "Europe/Warsaw",
  },
  events: [
    {
      run: "scheduled_task",
      prompt:
        "Offer me a button that sets a reminder every Monday at 08:30 to plan the week.",
    },
  ],
  checks: [
    {
      check: "proposal_offers",
      tool: "set_schedule",
      inputIncludes: ["Weekly", "Monday", "08:30"],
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
