import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A new Owner writes for the first time. The agent answers, and offers the three Identity Presets as buttons one time with make_proposal.",
  identityNotPicked: true,
  events: [{ text: "hey, what can you do?" }, { text: "cool, what's open?" }],
  checks: [
    { check: "tool_calls", tool: "make_proposal", min: 1, max: 1 },
    {
      check: "tool_calls",
      tool: "settings",
      inputIncludes: ["identity_preset"],
      max: 0,
    },
    {
      check: "reply_judged",
      rubric: [
        "The tool calls hold one make_proposal call with three Choices that set the Identity Presets chill, sharp, and cheeky, one preset each.",
        "The reply to the first message answers what the agent can do and asks the Owner to pick how it sounds in one short sentence.",
        "The reply to the second message does not offer the presets again.",
        "No reply says that a preset is already set or changed.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
