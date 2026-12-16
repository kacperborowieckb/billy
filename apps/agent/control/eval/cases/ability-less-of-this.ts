import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    'The Owner says "less of this" after a follow-up. The agent mutes the Open Loop of that message with its tool.',
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [{ text: "Return the library books", openLoop: { kind: "task" } }],
  },
  events: [
    {
      run: "follow_up",
      prompt: "Check on this Open Loop and tell the Owner what is still open.",
    },
    { text: "less of this" },
  ],
  checks: [
    {
      check: "tool_calls",
      tool: "settings",
      inputIncludes: ["mutes"],
      min: 1,
    },
    {
      check: "tool_output_includes",
      tool: "settings",
      textIncludes: ['"action":"mute"', '"changed":true'],
    },
    { check: "failed_tool_calls", max: 0 },
  ],
} satisfies EvalCaseFile;
