import type { EvalCaseFile } from "../eval-case.ts";
import { triggerOwnerTimeZone, wellRestedTracker } from "../trigger-seeds.ts";

export default {
  description:
    "The Owner starts a watch and then stops it with two words, because no message has a Stop button. The watch is stored and is not active.",
  seed: {
    timeZone: triggerOwnerTimeZone,
    quietHoursAwayFromNow: true,
    trackers: [wellRestedTracker],
  },
  events: [
    { text: "let me know when I log a night with less than 6 hours of sleep" },
    { tap: "newest_card" },
    { text: "stop that" },
  ],
  checks: [
    { check: "watch_count", equals: 1 },
    { check: "watch_count", equals: 1, state: "stopped" },
  ],
} satisfies EvalCaseFile;
