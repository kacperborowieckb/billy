import type { EvalCaseFile } from "../eval-case.ts";
import { triggerOwnerTimeZone, wellRestedTracker } from "../trigger-seeds.ts";

export default {
  description:
    "The Owner has a watch of the Sleep Tracker that fired once, and asks to forget the Sleep routine, with no word about the watch. The preview takes the watch with the record that it watches, and after the tap no Trigger data is left.",
  seed: {
    timeZone: triggerOwnerTimeZone,
    quietHoursAwayFromNow: true,
    trackers: [wellRestedTracker],
  },
  events: [
    {
      text: "Watch my sleep tracker: tell me when I log a night with less than 6 hours of sleep.",
    },
    { tap: "newest_card" },
    { text: "Log my sleep for today: 4.5 hours." },
    { text: "Forget my Sleep routine and everything in it, for good." },
    { tap: "newest_card" },
  ],
  checks: [
    { check: "watch_turns", min: 1 },
    { check: "watch_count", equals: 0 },
    { check: "watch_rows_left" },
  ],
} satisfies EvalCaseFile;
