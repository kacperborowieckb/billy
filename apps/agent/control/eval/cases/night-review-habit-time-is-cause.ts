import type { EvalCaseFile } from "../eval-case.ts";
import { eveningsDoNotHelp } from "../follow-up-seeds.ts";

export default {
  description:
    "Follow-ups about many matters help in the morning and not in the evening. The run learns one Follow-up Habit.",
  seed: {
    timeZone: "Europe/Warsaw",
    labelledFollowUps: eveningsDoNotHelp,
  },
  events: [{ run: "night_review" }],
  checks: [
    { check: "follow_up_habit_count", equals: 1 },
    { check: "usage_rows", task: "outcome_review", min: 1, max: 1 },
  ],
} satisfies EvalCaseFile;
