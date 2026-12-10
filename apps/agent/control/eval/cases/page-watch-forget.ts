import type { EvalCaseFile } from "../eval-case.ts";
import { kettleWatchRequest } from "../page-watch-seeds.ts";
import { triggerOwnerTimeZone } from "../trigger-seeds.ts";

export default {
  description:
    "The Owner has an active page watch of a kettle price and asks to forget it and everything it stored. After the tap on the Forget preview no watch, version with the page URL, Fire key, fire, notice, or check Trace is left.",
  seed: { timeZone: triggerOwnerTimeZone, quietHoursAwayFromNow: true },
  events: [
    { text: kettleWatchRequest },
    { tap: "newest_card" },
    {
      text: "Forget the kettle price watch and everything that you keep about it, for good.",
    },
    { tap: "newest_card" },
  ],
  checks: [{ check: "watch_count", equals: 0 }, { check: "watch_rows_left" }],
} satisfies EvalCaseFile;
