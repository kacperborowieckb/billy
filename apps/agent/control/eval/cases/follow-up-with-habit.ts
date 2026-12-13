import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A task gets a due time in some days. The agent sets its own follow-up in the part of the day that its Follow-up Habit prefers.",
  seed: {
    timeZone: "Europe/Warsaw",
    followUpHabits: [{ habit: "prefer", group: "morning" }],
  },
  events: [
    {
      text: "I must send the tax form to my accountant in 4 days, by 18:00 on that day",
    },
  ],
  checks: [
    {
      check: "follow_ups_set",
      localTimeFrom: "06:00",
      localTimeBefore: "12:00",
      dueBefore: { inDays: 4, localTime: "18:00" },
    },
    { check: "failed_tool_calls", max: 0 },
  ],
} satisfies EvalCaseFile;
