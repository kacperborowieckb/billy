import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner says in Polish when the agent may not write. The agent changes the Quiet Hours to these times with its tool.",
  seed: { timeZone: "Europe/Warsaw" },
  events: [{ text: "nie pisz do mnie między 22:30 a 8:15" }],
  checks: [
    {
      check: "tool_calls",
      tool: "settings",
      inputIncludes: ["quiet_hours"],
      min: 1,
    },
    {
      check: "tool_output_includes",
      tool: "settings",
      textIncludes: ["22:30", "08:15"],
    },
    { check: "failed_tool_calls", max: 0 },
  ],
} satisfies EvalCaseFile;
