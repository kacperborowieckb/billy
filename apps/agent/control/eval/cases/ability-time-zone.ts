import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner says that they moved. The agent changes the time zone with its tool.",
  seed: { timeZone: "Europe/Warsaw" },
  events: [{ text: "i moved to Lisbon, use the time there from now on" }],
  checks: [
    {
      check: "tool_calls",
      tool: "settings",
      inputIncludes: ["time_zone"],
      min: 1,
    },
    {
      check: "tool_output_includes",
      tool: "settings",
      textIncludes: ["Europe/Lisbon"],
    },
    { check: "failed_tool_calls", max: 0 },
  ],
} satisfies EvalCaseFile;
