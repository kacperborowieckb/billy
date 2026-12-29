import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner moves a Reminder. The agent changes it and creates no second Schedule.",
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
      text: "move my daily gym reminder to 19:00",
    },
  ],
  checks: [
    {
      check: "schedule_count",
      equals: 1,
    },
    {
      check: "schedule_matches",
      textIncludes: ["gym"],
      repeat: "Daily",
      localTime: "19:00",
    },
    {
      check: "tool_calls",
      tool: "schedules",
      inputIncludes: ['"op":"set"'],
      max: 0,
    },
    {
      check: "failed_tool_calls",
      max: 0,
    },
  ],
} satisfies EvalCaseFile;
