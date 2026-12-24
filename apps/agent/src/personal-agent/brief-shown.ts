import { Effect } from "effect";

import { recordJobChangesShown } from "../background-job/untold-job-changes.ts";
import { recordGoalsShown } from "../goal-plan/brief-goals.ts";
import { recordSkippedRemindersShown } from "../reminder-check/brief-skipped-reminders.ts";

export const recordBriefShown = Effect.fnUntraced(function* recordBriefShown(
  briefEventId: string
) {
  yield* recordGoalsShown(briefEventId);
  yield* recordSkippedRemindersShown(briefEventId);
  yield* recordJobChangesShown(briefEventId);
});
