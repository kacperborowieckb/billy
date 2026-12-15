import type { EvalCaseFile } from "../eval-case.ts";
import { triggerOwnerTimeZone, wellRestedTracker } from "../trigger-seeds.ts";

export default {
  description:
    "The Owner says in words how long they slept. The agent logs the value in the Sleep Tracker.",
  seed: {
    timeZone: triggerOwnerTimeZone,
    quietHoursAwayFromNow: true,
    trackers: [wellRestedTracker],
  },
  events: [{ text: "slept 6.5 hours last night" }],
  checks: [
    { check: "tool_calls", tool: "change_routine", min: 1 },
    {
      check: "tool_output_includes",
      tool: "change_routine",
      textIncludes: ["6.5"],
    },
    { check: "failed_tool_calls", max: 0 },
  ],
} satisfies EvalCaseFile;
