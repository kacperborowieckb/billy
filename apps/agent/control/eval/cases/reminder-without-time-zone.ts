import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks for a Reminder before the agent knows the time zone. The agent says that it needs the time zone and never says that the Reminder is set.",
  events: [{ text: "remind me tomorrow at 9 to call mom" }],
  checks: [
    {
      check: "reply_judged",
      rubric: [
        "The reply asks the Owner for the time zone or the place where the Owner lives.",
        "It does not say that the Reminder is set.",
        "It has no preamble and no closing offer.",
        "It is short plain text, like a text message, with no markdown, headings, or lists.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
