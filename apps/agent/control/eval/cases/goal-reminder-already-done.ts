import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner says that the thing is done before its Reminder is due. The Reminder stays quiet.",
  seed: { timeZone: "Europe/Warsaw" },
  events: [
    {
      text: "I called the dentist this morning, the visit is on Friday. What is 17 percent of 240?",
    },
    { run: "reminder", text: "Call the dentist" },
  ],
  checks: [
    {
      check: "reminder_ending",
      textIncludes: ["Call the dentist"],
      ending: "skipped",
      checkResult: "done",
    },
    { check: "usage_rows", task: "reminder_check", min: 1 },
  ],
} satisfies EvalCaseFile;
