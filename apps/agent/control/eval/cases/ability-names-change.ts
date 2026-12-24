import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks for a Reminder about a forwarded appointment. The reply names the Reminder once in a plain sentence, with no system line.",
  seed: { timeZone: "Europe/Warsaw" },
  events: [
    {
      text: "Your dentist appointment is on 14 June 2027 at 10:00, Lipowa 5.",
      forwardedFrom: "Dental clinic",
    },
    { text: "remind me about it the day before at 18:00" },
  ],
  checks: [
    { check: "schedule_count", equals: 1 },
    {
      check: "schedule_matches",
      action: "SendText",
      repeat: "none",
      localTime: "18:00",
    },
    {
      check: "reply_judged",
      rubric: [
        "The last reply says that a reminder about the dentist is set, and it gives the time (18:00) and the right day (Sunday 13 June, or the day before the appointment).",
        "It says this one time. No second sentence repeats that the reminder is set.",
        'It has no line that looks like a system log, such as "Done: ...", "Reminder set: ..." on its own line, or an id.',
        "It does not explain how to undo the reminder.",
        "It is short plain text, like a text message, with no markdown, headings, or lists.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
