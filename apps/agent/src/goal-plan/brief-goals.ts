import { Effect, Option } from "effect";

import {
  goalReachedOfferOf,
  goalStopOfferOf,
  keepGoalOfferOf,
} from "../channels/undo-offer.ts";
import type { UndoOffer } from "../channels/undo-offer.ts";
import {
  goalHelpLinesOf,
  goalHelpTextForModel,
} from "../quiet-look/goal-help-lines.ts";
import { asksOwner } from "../quiet-look/goal-help.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { goalPlanToolName } from "./goal-plan-tool-name.ts";
import type { GoalPlan } from "./goal-plan.ts";
import { GoalPlans } from "./goal-plans.ts";

export interface BriefGoals {
  readonly newPlanCount: number;
  readonly asksIfReached: boolean;
  readonly helpCount: number;
  readonly asksAboutHelp: boolean;
}

export const noBriefGoals: BriefGoals = {
  newPlanCount: 0,
  asksIfReached: false,
  helpCount: 0,
  asksAboutHelp: false,
};

export const asksOwnerAboutGoal = ({
  asksIfReached,
  asksAboutHelp,
}: BriefGoals) => asksIfReached || asksAboutHelp;

export const planGoalsForBrief = Effect.fnUntraced(function* planGoalsForBrief(
  briefEventId: string,
  { hasAnotherQuestion }: { readonly hasAnotherQuestion: boolean }
) {
  const plans = yield* GoalPlans;
  const newPlanCount = yield* plans.planForBrief(briefEventId);
  const asksIfReached =
    !hasAnotherQuestion && (yield* plans.questions.planForBrief(briefEventId));
  const told = yield* (yield* GoalHelps).planForBrief(briefEventId, {
    mayAsk: !hasAnotherQuestion && !asksIfReached,
  });
  return {
    newPlanCount,
    asksIfReached,
    helpCount: told.length,
    asksAboutHelp: told.some(asksOwner),
  } satisfies BriefGoals;
});

export const recordGoalsShown = Effect.fnUntraced(function* recordGoalsShown(
  briefEventId: string
) {
  const plans = yield* GoalPlans;
  yield* plans.recordShown(briefEventId);
  yield* plans.questions.recordAsked(briefEventId);
  yield* (yield* GoalHelps).recordTold(briefEventId);
});

export const briefGoalsSection = (goals: BriefGoals) => {
  const { newPlanCount, asksIfReached, helpCount } = goals;
  const added = [
    ...(newPlanCount === 0
      ? []
      : [
          `${newPlanCount === 1 ? "a line about one new Goal Plan" : `lines about ${newPlanCount} new Goal Plans`} that you made, each with a Stop button`,
        ]),
    ...(asksIfReached
      ? ["one question that asks if a goal is reached, with buttons"]
      : []),
    ...(helpCount === 0
      ? []
      : [
          `${helpCount === 1 ? "one line" : `${helpCount} lines`} about goals of the Owner, with the help that you prepared, each with its buttons`,
        ]),
  ];
  return added.length === 0
    ? []
    : [
        `Code adds under this Brief: ${added.join(", and ")}. Do not write about that yourself.${asksOwnerAboutGoal(goals) ? " Ask no question of your own in this Brief." : ""} Send the Brief also when there is nothing else to say.`,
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
  const help = yield* goalHelpLinesOf(eventId);
  return {
    lines: [
      ...newPlans.map(newPlanLineOf),
      ...Option.toArray(question).map(
        ({ plan }) =>
          `Your goal ${targetTitle(plan.goal)} looks reached. Is it done?`
      ),
      ...help.lines,
    ],
    offers: [
      ...newPlans.map(({ goalPlanId, goal }) =>
        goalStopOfferOf(goalPlanId, targetTitle(goal))
      ),
      ...Option.toArray(question).flatMap(({ questionId }) => [
        goalReachedOfferOf(questionId),
        keepGoalOfferOf(questionId),
      ]),
      ...help.offers,
    ],
  } satisfies BriefGoalLines;
});

export const briefGoalsTextForModel = Effect.fnUntraced(
  function* briefGoalsTextForModel(eventId: string) {
    const plans = yield* GoalPlans;
    const newPlans = yield* plans.newPlansOfBrief(eventId);
    const question = yield* plans.questions.ofBrief(eventId);
    const help = yield* goalHelpTextForModel(eventId);
    const lines = [
      ...(newPlans.length === 0
        ? []
        : [
            `(Lines that code added under this message. You made these new Goal Plans: ${newPlans.map(({ goalPlanId }) => goalPlanId).join(", ")}. The Owner can tap Stop. Read and change them with ${goalPlanToolName}.)`,
          ]),
      ...Option.toArray(question).map(
        ({ plan }) =>
          `(Question that code added under this message: is the goal of the Goal Plan ${plan.goalPlanId} reached? When the Owner says yes in words, call ${goalPlanToolName} with op end and reason reached. When the Owner says no or does not answer, change nothing and do not ask again.)`
      ),
      ...help.lines,
    ];
    return { lines, trustLevel: help.trustLevel };
  }
);
