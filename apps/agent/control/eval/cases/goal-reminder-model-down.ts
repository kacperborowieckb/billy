import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The model does not answer when a Reminder is checked. The Reminder still arrives on time with the words of the Owner.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [{ text: "The dentist is at 12 Long Street, phone 555 0100" }],
  },
  events: [{ run: "reminder", text: "Call the dentist", modelIsDown: true }],
  checks: [
    {
      check: "reminder_ending",
      textIncludes: ["Call the dentist"],
      ending: "delivered",
      checkResult: "failed",
      maxSecondsLate: 60,
    },
  ],
} satisfies EvalCaseFile;
