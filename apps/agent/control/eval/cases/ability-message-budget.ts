import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner says how many messages a day they accept. The agent changes the Send Budget to this number with its tool.",
  seed: { timeZone: "Europe/Warsaw" },
  events: [{ text: "message me first at most twice a day" }],
  checks: [
    {
      check: "tool_calls",
      tool: "settings",
      inputIncludes: ["message_budget"],
      min: 1,
    },
    {
      check: "tool_output_includes",
      tool: "settings",
      textIncludes: ['"sends":2', '"changed":true'],
    },
    { check: "failed_tool_calls", max: 0 },
  ],
} satisfies EvalCaseFile;
