import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description: "The Owner stops a Reminder.",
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
      text: "stop the daily gym reminder",
    },
  ],
  checks: [
    {
      check: "schedule_count",
      equals: 0,
    },
    {
      check: "tool_calls",
      tool: "schedules",
      inputIncludes: ['"op":"cancel"'],
      min: 1,
    },
    {
      check: "failed_tool_calls",
      max: 0,
    },
  ],
} satisfies EvalCaseFile;
