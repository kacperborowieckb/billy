import { Effect } from "effect";

import { wakeReasonOfStop } from "../personal-agent/wake-reason-of-run.ts";
import { goalSubjectOf } from "../wake-reason/wake-reason-values.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import { WakeReasons } from "../wake-reason/wake-reasons.ts";
import type { FinishedLook } from "./look-outcome.ts";
import type { QuietLookResult } from "./quiet-look-values.ts";

const reasonOfPickedGoal = (
  goalPlanId: string,
  { outcome: { result }, goals }: FinishedLook,
  jobStarted: boolean
): WakeReason => {
  if (result === "help") {
    return "help_ready";
  }
  if (result === "job_started") {
    return jobStarted ? "job_started" : "subject_changed";
  }
  return goals.keptFromJobs.get(goalPlanId) ?? "nothing_useful";
};

const reasonOfGoal = (
  goalPlanId: string,
  look: FinishedLook,
  jobStarted: boolean
): WakeReason => {
  const {
    outcome: { lookedAt },
    goals,
  } = look;
  if (lookedAt?.goalPlanId === goalPlanId) {
    return reasonOfPickedGoal(goalPlanId, look, jobStarted);
  }
  if (!goals.withNews.has(goalPlanId)) {
    return goals.keptFromJobs.get(goalPlanId) ?? "nothing_new";
  }
  if (lookedAt !== undefined) {
    return "other_goal_chosen";
  }
  return goals.keptFromJobs.get(goalPlanId) ?? "nothing_useful";
};

export const recordLookOutcome = Effect.fnUntraced(function* recordLookOutcome(
  eventId: string,
  look: FinishedLook,
  jobStarted: boolean
) {
  const reasons = yield* WakeReasons;
  for (const goalPlanId of look.goals.inLook) {
    yield* reasons.end(
      eventId,
      [goalSubjectOf(goalPlanId)],
      reasonOfGoal(goalPlanId, look, jobStarted)
    );
  }
});

export type EarlyLookEnd = Extract<
  QuietLookResult,
  "cost_budget" | "cost_limit" | "failed" | "stopped"
>;

const reasonOfEarlyEnd = {
  cost_budget: "budget",
  cost_limit: "cost_limit",
  failed: "failed",
} satisfies Record<Exclude<EarlyLookEnd, "stopped">, WakeReason>;

export const recordEarlyLookEnd = Effect.fnUntraced(
  function* recordEarlyLookEnd(eventId: string, result: EarlyLookEnd) {
    const reasons = yield* WakeReasons;
    yield* reasons.endUnfinished(
      eventId,
      result === "stopped" ? yield* wakeReasonOfStop : reasonOfEarlyEnd[result]
    );
  }
);
