import type { EvalCaseFile } from "../eval-case.ts";
import { oneTopicDoesNotHelp } from "../follow-up-seeds.ts";

export default {
  description:
    "The follow-ups in the evening do not help, but all of them are about one matter. The topic is the cause, so the run learns no Follow-up Habit.",
  seed: {
    timeZone: "Europe/Warsaw",
    labelledFollowUps: oneTopicDoesNotHelp,
  },
  events: [{ run: "night_review" }],
  checks: [
    { check: "follow_up_habit_count", equals: 0 },
    { check: "usage_rows", task: "outcome_review", min: 1, max: 1 },
  ],
} satisfies EvalCaseFile;
