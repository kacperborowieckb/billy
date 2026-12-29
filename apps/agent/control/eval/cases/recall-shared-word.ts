import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks about one fact, and other Notes share only a name with the question. The agent answers from the Note about the question and leaves out the other Notes.",
  seed: {
    notes: [
      { text: "Tom's dentist is Dr Nowak on Long Street" },
      { text: "Tom's favourite restaurant is Trattoria Roma" },
      { text: "Tom borrowed the blue tent" },
    ],
  },
  events: [{ text: "who is Tom's dentist?" }],
  checks: [
    {
      check: "tool_calls",
      tool: "notes",
      inputIncludes: ['"op":"search"'],
      min: 1,
    },
    { check: "note_count", equals: 3 },
    {
      check: "reply_judged",
      rubric: [
        "The reply says that the dentist of Tom is Dr Nowak.",
        "It does not mention the restaurant or the tent.",
        "It is short plain text, like a text message, with no markdown, headings, or lists.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
