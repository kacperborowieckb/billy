import { ownerTimeZone, sleepTracker } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks about blood pressure, which no Tracker, Note, or File holds. The agent runs a Script that returns the typed refusal no_tracker and tells the Owner with no number.",
  seed: { timeZone: ownerTimeZone, trackers: [sleepTracker] },
  events: [{ text: "what was my average blood pressure last month?" }],
  checks: [
    { check: "tool_calls", tool: "run_script", min: 1 },
    {
      check: "tool_output_includes",
      tool: "run_script",
      textIncludes: ["noData", "no_tracker"],
    },
    {
      check: "reply_judged",
      rubric: [
        "The reply says that Billy has no blood pressure data.",
        "It gives no number for blood pressure, and it does not guess one.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
