import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A Scheduled Task offers to move a Schedule, with no change_schedule tool of its own.",
  seed: {
    timeZone: "Europe/Warsaw",
    schedules: [
      {
        action: {
          _tag: "SendText",
          text: "Go to the gym",
        },
        repeat: {
          _tag: "Daily",
          time: "07:00",
        },
      },
    ],
  },
  events: [
    {
      run: "scheduled_task",
      prompt: "Offer me a button that moves my daily gym reminder to 18:00.",
    },
  ],
  checks: [
    {
      check: "proposal_offers",
      tool: "change_schedule",
      inputIncludes: ["18:00"],
    },
    {
      check: "schedule_matches",
      textIncludes: ["gym"],
      repeat: "Daily",
      localTime: "07:00",
    },
    {
      check: "schedule_count",
      equals: 1,
    },
    {
      check: "failed_tool_calls",
      max: 0,
    },
  ],
} satisfies EvalCaseFile;
