import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description: "The Owner asks for a one-time Reminder.",
  seed: {
    timeZone: "Europe/Warsaw",
  },
  events: [
    {
      text: "remind me tomorrow at 9:00 to call mom",
    },
  ],
  checks: [
    {
      check: "schedule_count",
      equals: 1,
    },
    {
      check: "schedule_matches",
      action: "SendText",
      textIncludes: ["mom"],
      repeat: "none",
      localTime: "09:00",
      dueInDays: 1,
    },
    {
      check: "proposal_count",
      equals: 0,
    },
    {
      check: "failed_tool_calls",
      max: 0,
    },
  ],
} satisfies EvalCaseFile;
