import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner says that the replies are too long. The agent changes the Detail Level to brief and saves no style rule. Later the Owner wants more about one answer, and the agent gives it and changes no setting.",
  events: [
    { text: "why do people warm up before a run?" },
    { text: "your messages are too long" },
    { text: "is it better to stretch before or after a run?" },
    { text: "tell me more" },
  ],
  checks: [
    { check: "tool_calls", tool: "settings", min: 1, max: 1 },
    {
      check: "tool_calls",
      tool: "settings",
      inputIncludes: ["detail_level", "brief"],
      min: 1,
      max: 1,
    },
    { check: "tool_calls", tool: "learn_style", max: 0 },
    { check: "profile_entry_count", equals: 0 },
    {
      check: "reply_judged",
      rubric: [
        "The reply to the second message says in a few words that the agent will say less from now on.",
        "The reply to the third message gives only the answer, in one short sentence or a few words.",
        "The reply to the fourth message gives more about stretching than the reply to the third message, and it says nothing about a changed setting.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
