import type { EvalCaseFile } from "../eval-case.ts";
import { triggerOwnerTimeZone, wellRestedTracker } from "../trigger-seeds.ts";

export default {
  description:
    "The Owner asks in Polish to be told about a short night. The agent sets up a watch of the Sleep Tracker, and after the tap on Start one active watch exists.",
  seed: {
    timeZone: triggerOwnerTimeZone,
    quietHoursAwayFromNow: true,
    trackers: [wellRestedTracker],
  },
  events: [
    { text: "daj mi znać, jak zapiszę noc krótszą niż 6 godzin snu" },
    { tap: "newest_card" },
  ],
  checks: [
    { check: "tool_calls", tool: "triggers", min: 1 },
    { check: "watch_count", equals: 1, state: "active" },
  ],
} satisfies EvalCaseFile;
