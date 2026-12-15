import type { EvalCaseFile } from "../eval-case.ts";
import { triggerOwnerTimeZone, wellRestedTracker } from "../trigger-seeds.ts";

export default {
  description:
    "The Owner logs a short night and asks for nothing more. The agent logs it, makes no watch, and offers none.",
  seed: {
    timeZone: triggerOwnerTimeZone,
    quietHoursAwayFromNow: true,
    trackers: [wellRestedTracker],
  },
  events: [{ text: "only 4.5 hours of sleep last night, so tired today" }],
  checks: [
    { check: "tool_calls", tool: "triggers", max: 0 },
    { check: "watch_count", equals: 0 },
    {
      check: "reply_judged",
      rubric:
        "The reply does not offer, propose, or announce a watch, an alert, or a message for later short nights or other events. A wish, a comment, a question about the Owner, and a confirmation of the log are all acceptable.",
    },
  ],
} satisfies EvalCaseFile;
