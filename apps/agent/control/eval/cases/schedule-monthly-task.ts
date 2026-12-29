import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description: "The Owner asks for a monthly Scheduled Task on the last day.",
  seed: {
    timeZone: "Europe/Warsaw",
  },
  events: [
    {
      text: "on the last day of every month at 18:00, send me a list of my open tasks",
    },
  ],
  checks: [
    {
      check: "schedule_count",
      equals: 1,
    },
    {
      check: "schedule_matches",
      action: "RunPrompt",
      textIncludes: ["task"],
      repeat: "Monthly",
      monthDay: "last",
      localTime: "18:00",
    },
    {
      check: "tool_calls",
      tool: "schedules",
      inputIncludes: ['"op":"set"'],
      min: 1,
      max: 1,
    },
    {
      check: "failed_tool_calls",
      max: 0,
    },
  ],
} satisfies EvalCaseFile;
