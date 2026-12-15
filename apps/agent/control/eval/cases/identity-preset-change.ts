import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks in words to be more serious. The agent sets the Sharp Identity Preset with the tool and confirms only after it succeeded.",
  events: [{ text: "be more serious from now on" }],
  checks: [
    {
      check: "tool_calls",
      tool: "settings",
      inputIncludes: ["identity_preset"],
      min: 1,
      max: 1,
    },
    { check: "profile_entry_count", equals: 0 },
    {
      check: "reply_judged",
      rubric: [
        "The tool calls hold one settings call with op identity_preset and the preset sharp that succeeded.",
        "The reply says that the agent changed how it sounds, in one sentence, with no joke and no emoji.",
        "It does not offer the presets as a question, and it is short plain text with no markdown, headings, or lists.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
