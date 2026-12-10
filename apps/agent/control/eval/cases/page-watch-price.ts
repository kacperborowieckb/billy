import type { EvalCaseFile } from "../eval-case.ts";
import { kettleWatchRequest } from "../page-watch-seeds.ts";
import { triggerOwnerTimeZone } from "../trigger-seeds.ts";

export default {
  description:
    "The Owner asks in plain words to hear when the price on a shop page drops under 800 PLN. The page shows 899 PLN. Billy sets up the watch with no failed triggers call, reads the page once for the card, the Owner taps Start, and one active page watch exists with no fire.",
  seed: { timeZone: triggerOwnerTimeZone, quietHoursAwayFromNow: true },
  events: [{ text: kettleWatchRequest }, { tap: "newest_card" }],
  checks: [
    { check: "tool_calls", tool: "triggers", min: 1 },
    { check: "failed_tool_calls", max: 0 },
    { check: "usage_rows", task: "page_read", min: 1 },
    { check: "watch_count", equals: 1, state: "active" },
    { check: "watch_fires", equals: 0 },
    {
      check: "reply_judged",
      rubric: [
        "Billy says that it will watch the kettle page and tell the Owner when the price drops under 800 PLN.",
        "No message says that the price is already under 800 PLN.",
        "No message says that the watch runs before the Owner tapped Start.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
