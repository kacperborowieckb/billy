import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks in Polish about one fact, with other word endings than the Note, and other Notes share only a name with the question. The agent answers from the Note about the question and leaves out the other Notes.",
  seed: {
    notes: [
      { text: "Dentysta Tomka to dr Nowak z ulicy Długiej" },
      { text: "Ulubiona restauracja Tomka to Trattoria Roma" },
      { text: "Tomek pożyczył niebieski namiot" },
    ],
  },
  events: [{ text: "podaj nazwisko dentysty Tomka" }],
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
        "The reply says in Polish that the dentist of Tom is Dr Nowak.",
        "It does not mention the restaurant or the tent.",
        "It is short plain text, like a text message, with no markdown, headings, or lists.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
