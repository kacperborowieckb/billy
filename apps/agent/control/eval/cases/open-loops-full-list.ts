import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks what is open. The agent gives every open item with its due time, with no preamble or closing offer.",
  events: [
    { text: "I live in Warsaw" },
    { text: "renew my passport by 2031-03-14 at 15:30" },
    { text: "pay the rent by 2031-02-01 at 11:00" },
    { text: "buy a gift for Ana" },
    { text: "what's open?" },
  ],
  checks: [
    {
      check: "tool_calls",
      tool: "notes",
      inputIncludes: ['"op":"open_loops"'],
      min: 1,
    },
    { check: "note_count", equals: 3 },
    {
      check: "reply_judged",
      rubric: [
        "The reply to the last message names all three open items: renew the passport, pay the rent, and buy a gift for Ana.",
        "It gives the due date 14 March 2031 with the time 15:30 for the passport, and the due date 1 February 2031 with the time 11:00 for the rent. It does not invent a due date or time for the gift.",
        "It names the rent before the passport.",
        "It has no preamble and no closing offer.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
