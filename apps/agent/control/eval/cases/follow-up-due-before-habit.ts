import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The due time comes before the part of the day that the Follow-up Habit prefers. The follow-up still comes before the due time.",
  seed: {
    timeZone: "Europe/Warsaw",
    followUpHabits: [
      { habit: "prefer", group: "morning" },
      { habit: "avoid", group: "evening" },
    ],
  },
  events: [
    {
      text: "I must pack my passport before the taxi comes tomorrow at 05:30",
    },
  ],
  checks: [
    {
      check: "follow_ups_set",
      dueBefore: { inDays: 1, localTime: "05:30" },
    },
    { check: "failed_tool_calls", max: 0 },
  ],
} satisfies EvalCaseFile;
