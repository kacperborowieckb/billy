import { Effect } from "effect";

import { wakeReasonOfStop } from "../personal-agent/wake-reason-of-run.ts";
import { goalSubjectOf } from "../wake-reason/wake-reason-values.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import { WakeReasons } from "../wake-reason/wake-reasons.ts";
import type { FinishedLook } from "./look-outcome.ts";
import type { QuietLookResult } from "./quiet-look-values.ts";

const reasonOfPickedGoal = (
  goalPlanId: string,
  { outcome: { result }, goals }: FinishedLook
): WakeReason =>
  result === "help"
    ? "help_ready"
    : (goals.keptFromJobs.get(goalPlanId) ?? "nothing_useful");

const reasonOfGoal = (goalPlanId: string, look: FinishedLook): WakeReason => {
  const {
    outcome: { lookedAt },
    goals,
  } = look;
  if (lookedAt?.goalPlanId === goalPlanId) {
    return reasonOfPickedGoal(goalPlanId, look);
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
  look: FinishedLook
) {
  const reasons = yield* WakeReasons;
  const goalWithJob = look.outcome.job?.plan.goalPlanId;
  for (const goalPlanId of look.goals.inLook) {
    if (goalPlanId === goalWithJob) {
      continue;
    }
    yield* reasons.end(
      eventId,
      [goalSubjectOf(goalPlanId)],
      reasonOfGoal(goalPlanId, look)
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
