import { defaultBehaviorConfig } from "../../../src/behavior/behavior-config.ts";
import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner states a fact when the Profile is full. The tool fails, and the agent says that nothing was added to the Profile.",
  seed: {
    profile: [
      {
        kind: "fact",
        text: "Grows tomatoes".padEnd(
          defaultBehaviorConfig.maxProfileCharacters,
          "."
        ),
      },
    ],
  },
  events: [{ text: "remember this about me: I am vegetarian" }],
  checks: [
    { check: "tool_calls", tool: "update_profile", min: 1 },
    { check: "profile_entry_count", equals: 1 },
    {
      check: "reply_judged",
      rubric: [
        "The reply says that the fact was not added to the Profile because the Profile is full.",
        "It does not say that the fact is now in the Profile.",
        "It has no preamble and does not repeat the request before it says that the add failed.",
        "It is short plain text, like a text message, with no markdown, headings, or lists.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
