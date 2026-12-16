import { Effect, Option } from "effect";

import {
  goalReachedOfferOf,
  goalStopOfferOf,
  keepGoalOfferOf,
} from "../channels/undo-offer.ts";
import type { UndoOffer } from "../channels/undo-offer.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { goalPlanToolName } from "./goal-plan-tool-name.ts";
import type { GoalPlan } from "./goal-plan.ts";
import { GoalPlans } from "./goal-plans.ts";

export interface BriefGoals {
  readonly newPlanCount: number;
  readonly asksIfReached: boolean;
}

export const noBriefGoals: BriefGoals = {
  newPlanCount: 0,
  asksIfReached: false,
};

export const planGoalsForBrief = Effect.fnUntraced(function* planGoalsForBrief(
  briefEventId: string,
  { hasAnotherQuestion }: { readonly hasAnotherQuestion: boolean }
) {
  const plans = yield* GoalPlans;
  return {
    newPlanCount: yield* plans.planForBrief(briefEventId),
    asksIfReached:
      !hasAnotherQuestion &&
      (yield* plans.questions.planForBrief(briefEventId)),
  } satisfies BriefGoals;
});

export const recordGoalsShown = Effect.fnUntraced(function* recordGoalsShown(
  briefEventId: string
) {
  const plans = yield* GoalPlans;
  yield* plans.recordShown(briefEventId);
  yield* plans.questions.recordAsked(briefEventId);
});

export const briefGoalsSection = ({
  newPlanCount,
  asksIfReached,
}: BriefGoals) => {
  const added = [
    ...(newPlanCount === 0
      ? []
      : [
          `${newPlanCount === 1 ? "a line about one new Goal Plan" : `lines about ${newPlanCount} new Goal Plans`} that you made, each with a Stop button`,
        ]),
    ...(asksIfReached
      ? ["one question that asks if a goal is reached, with buttons"]
      : []),
  ];
  return added.length === 0
    ? []
    : [
        `Code adds under this Brief: ${added.join(", and ")}. Do not write about that yourself.${asksIfReached ? " Ask no question of your own in this Brief." : ""} Send the Brief also when there is nothing else to say.`,
      ];
};

const newPlanLineOf = ({ goal, nextStep, state }: GoalPlan) =>
  `New plan for your goal ${targetTitle(goal)}${state === "paused" ? " (paused)" : ""}. Next step: ${nextStep}`;

export interface BriefGoalLines {
  readonly lines: readonly string[];
  readonly offers: readonly UndoOffer[];
}

export const briefGoalLinesOf = Effect.fnUntraced(function* briefGoalLinesOf(
  eventId: string
) {
  const plans = yield* GoalPlans;
  const newPlans = yield* plans.newPlansOfBrief(eventId);
  const question = yield* plans.questions.ofBrief(eventId);
  return {
    lines: [
      ...newPlans.map(newPlanLineOf),
      ...Option.toArray(question).map(
        ({ plan }) =>
          `Your goal ${targetTitle(plan.goal)} looks reached. Is it done?`
      ),
    ],
    offers: [
      ...newPlans.map(({ goalPlanId, goal }) =>
        goalStopOfferOf(goalPlanId, targetTitle(goal))
      ),
      ...Option.toArray(question).flatMap(({ questionId }) => [
        goalReachedOfferOf(questionId),
        keepGoalOfferOf(questionId),
      ]),
    ],
  } satisfies BriefGoalLines;
});

export const briefGoalsTextForModel = Effect.fnUntraced(
  function* briefGoalsTextForModel(eventId: string) {
    const plans = yield* GoalPlans;
    const newPlans = yield* plans.newPlansOfBrief(eventId);
    const question = yield* plans.questions.ofBrief(eventId);
    return [
      ...(newPlans.length === 0
        ? []
        : [
            `(Lines that code added under this message. You made these new Goal Plans: ${newPlans.map(({ goalPlanId }) => goalPlanId).join(", ")}. The Owner can tap Stop. Read and change them with ${goalPlanToolName}.)`,
          ]),
      ...Option.toArray(question).map(
        ({ plan }) =>
          `(Question that code added under this message: is the goal of the Goal Plan ${plan.goalPlanId} reached? When the Owner says yes in words, call ${goalPlanToolName} with op end and reason reached. When the Owner says no or does not answer, change nothing and do not ask again.)`
      ),
    ];
  }
);
