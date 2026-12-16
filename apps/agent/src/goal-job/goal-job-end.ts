import { Effect, Option } from "effect";

import type { WatchSuggestion } from "../goal-watch/watch-suggestion.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { NewGoalHelp } from "../quiet-look/goal-help.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import { Triggers } from "../trigger/triggers.ts";
import {
  keepFailedResearchNote,
  keepResearchNote,
  markGoalJobDone,
  markGoalJobFailed,
} from "./goal-job-rows.ts";

export interface FinishedGoalJob {
  readonly jobId: string;
  readonly stepNumber: number;
  readonly goalPlanId: string;
  readonly help: NewGoalHelp | undefined;
  readonly suggestion: Option.Option<WatchSuggestion>;
}

export const finishGoalJob = Effect.fnUntraced(function* finishGoalJob({
  jobId,
  stepNumber,
  goalPlanId,
  help,
  suggestion,
}: FinishedGoalJob) {
  const { database } = yield* AgentStorage;
  const helps = yield* GoalHelps;
  const triggers = yield* Triggers;
  return yield* database.transaction(() =>
    Effect.gen(function* finishGoalJobEffect() {
      if (!(yield* markGoalJobDone(database, jobId, stepNumber))) {
        return false;
      }
      yield* keepResearchNote(
        database,
        goalPlanId,
        help === undefined ? "nothing_useful" : null
      );
      if (help !== undefined) {
        yield* helps.add(help);
      }
      if (Option.isSome(suggestion)) {
        yield* triggers.propose(suggestion.value.trigger);
        yield* helps.add(suggestion.value.help);
      }
      return true;
    })
  );
});

export const failGoalJob = Effect.fnUntraced(function* failGoalJob(
  jobId: string
) {
  const { database } = yield* AgentStorage;
  return yield* database.transaction(() =>
    Effect.gen(function* failGoalJobEffect() {
      const goalPlanId = yield* markGoalJobFailed(database, jobId);
      if (Option.isSome(goalPlanId)) {
        yield* keepFailedResearchNote(database, goalPlanId.value);
      }
      return Option.isSome(goalPlanId);
    })
  );
});
