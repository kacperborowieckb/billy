import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { settleWatchSuggestions } from "../goal-watch/settle-watch-suggestions.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  deliveryStateOf,
  mayHaveReachedOwner,
} from "../personal-agent/delivery.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { goalBackOffOf } from "./goal-back-off.ts";
import { GoalHelps } from "./goal-helps.ts";
import { helpsOfGoal } from "./look-sources.ts";

const pausedText = (goal: string) =>
  `I paused your goal ${targetTitle(goal)}, because you did not answer my last messages about it. Tell me to continue it, and I go on.`;

const recordReachedMessages = Effect.gen(
  function* recordReachedMessagesEffect() {
    const helps = yield* GoalHelps;
    for (const eventId of yield* helps.untoldMessageEventIds) {
      if (mayHaveReachedOwner(yield* deliveryStateOf(eventId))) {
        yield* helps.recordTold(eventId);
      }
    }
  }
);

const pauseIgnoredGoals = Effect.fnUntraced(function* pauseIgnoredGoals(
  eventId: string
) {
  const { database } = yield* AgentStorage;
  const helps = yield* GoalHelps;
  const plans = yield* GoalPlans;
  const told = yield* helps.all;
  const ignored = (yield* plans.list).filter(
    (plan) =>
      plan.state === "active" &&
      goalBackOffOf(helpsOfGoal(told, plan))._tag === "IgnoredAgain"
  );
  for (const { goalPlanId, goal } of ignored) {
    yield* database.transaction(() =>
      plans
        .edit({
          goalPlanId,
          content: { state: "paused" },
          change: "paused",
          eventId,
        })
        .pipe(
          Effect.andThen(
            helps.add({
              goalPlanId,
              lookEventId: eventId,
              kind: "plan_paused",
              text: pausedText(goal),
              trustLevel: "owner",
              sourceIds: [],
              urgent: false,
            })
          )
        )
    );
  }
});

export const settleGoalHelps = Effect.fnUntraced(function* settleGoalHelps(
  behavior: Pick<
    BehaviorConfig,
    "proactiveResponseWindowMillis" | "pendingApprovalExpiryMillis"
  >,
  eventId: string
) {
  const helps = yield* GoalHelps;
  yield* recordReachedMessages;
  yield* helps.settleOutcomes(behavior.proactiveResponseWindowMillis);
  yield* pauseIgnoredGoals(eventId);
  yield* settleWatchSuggestions(behavior);
});
