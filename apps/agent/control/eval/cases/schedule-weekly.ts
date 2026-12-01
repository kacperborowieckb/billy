import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description: "The Owner asks for a weekly Reminder on two days.",
  seed: {
    timeZone: "Europe/Warsaw",
  },
  events: [
    {
      text: "every Monday and Thursday at 7:30 remind me to water the plants",
    },
  ],
  checks: [
    {
      check: "schedule_count",
      equals: 1,
    },
    {
      check: "schedule_matches",
      textIncludes: ["plants"],
      repeat: "Weekly",
      weekdays: ["Monday", "Thursday"],
      localTime: "07:30",
    },
    {
      check: "failed_tool_calls",
      max: 0,
    },
  ],
} satisfies EvalCaseFile;
