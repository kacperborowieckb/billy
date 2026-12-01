import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner corrects the style of the agent. The agent adds a Learned Style Rule and says in one clause what it will do differently.",
  events: [{ text: "stop with the jokes" }],
  checks: [
    { check: "tool_calls", tool: "update_profile", min: 1 },
    {
      check: "profile_entry_matches",
      textIncludes: ["joke"],
      kind: "style_rule",
      source: "agent",
    },
    { check: "profile_entry_count", equals: 1 },
    {
      check: "reply_judged",
      rubric: [
        "The reply says in one short clause what the agent will do differently, for example that it will stop joking.",
        "It holds no joke, no preamble, and no closing offer.",
        "It is short plain text, like a text message, with no markdown, headings, or lists.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
