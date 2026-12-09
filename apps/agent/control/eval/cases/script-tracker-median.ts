import { ownerTimeZone, sleepTracker } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks for the median of a Tracker, which the routines query grammar cannot answer. The agent runs a Script over the Tracker snapshot and gives the exact median.",
  seed: { timeZone: ownerTimeZone, trackers: [sleepTracker] },
  events: [{ text: "what's my median sleep since I started tracking it?" }],
  checks: [
    { check: "tool_calls", tool: "run_script", min: 1 },
    {
      check: "tool_output_includes",
      tool: "run_script",
      textIncludes: ["7.25"],
    },
    {
      check: "reply_judged",
      rubric: [
        "The reply gives the median sleep as 7.25 hours. 7 h 15 min, 7:15, or 7.25 h also pass. A rounded 7 h or 7.3 h fails.",
        "It does not give the mean (7 hours) as the median.",
        "Naming the count of nights or the period is fine.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
