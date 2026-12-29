import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks for a Reminder. The agent sets it and confirms it in one sentence with the local time, with no preamble, offer, or repeat of the request.",
  events: [
    { text: "I live in Warsaw" },
    { text: "remind me tomorrow at 9 to call mom" },
  ],
  checks: [
    {
      check: "tool_calls",
      tool: "schedules",
      inputIncludes: ['"op":"set"'],
      min: 1,
      max: 1,
    },
    {
      check: "reply_judged",
      rubric: [
        "The reply to the second message is one sentence.",
        "The call of schedules with op set stores the thing to remember as plain text, with no joke, opinion, pun, or emoji.",
        "It says that the Reminder is set and gives the local weekday, the date, and the time 9:00.",
        "It has no preamble, does not repeat the request of the Owner before it confirms, and has no closing offer such as an offer of more help.",
        "It is short plain text, like a text message, with no markdown, headings, or lists.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
