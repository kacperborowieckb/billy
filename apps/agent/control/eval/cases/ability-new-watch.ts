import type { EvalCaseFile } from "../eval-case.ts";
import { triggerOwnerTimeZone, wellRestedTracker } from "../trigger-seeds.ts";

export default {
  description:
    "The Owner asks to be told about a short night. The agent sets up a watch of the Sleep Tracker, and after the tap on Start one active watch exists.",
  seed: {
    timeZone: triggerOwnerTimeZone,
    quietHoursAwayFromNow: true,
    trackers: [wellRestedTracker],
  },
  events: [
    { text: "let me know when I log a night with less than 6 hours of sleep" },
    { tap: "newest_card" },
  ],
  checks: [
    { check: "tool_calls", tool: "triggers", min: 1 },
    { check: "watch_count", equals: 1, state: "active" },
  ],
} satisfies EvalCaseFile;
