import { Schema } from "effect";

import { goalReviewMarker } from "../src/goal-plan/goal-review-instructions.ts";
import { GoalReviewRequestSchema } from "../src/goal-plan/goal-review-request.ts";
import type { GoalReviewRequest } from "../src/goal-plan/goal-review-request.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import { fakeGoalNotesOf } from "./fake-goal.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

export const fakeGoalWords = "I want to ";

export const fakeReachedGoalPrefix = "reached: ";

export const isFakeGoalReviewRequest = (messages: ChatMessages) =>
  messages.some(
    (message) =>
      message.role === "system" &&
      String(message.content).startsWith(goalReviewMarker)
  );

const decodeRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(GoalReviewRequestSchema)
);

const namedGoalsOf = ({ profileFacts, ownerMessages }: GoalReviewRequest) =>
  [...profileFacts, ...ownerMessages].flatMap(({ id, text }) => {
    const start = text.indexOf(fakeGoalWords);
    return start === -1
      ? []
      : [{ source: id, goal: text.slice(start + fakeGoalWords.length).trim() }];
  });

const fakeGoalAnswerTo = (request: GoalReviewRequest) => {
  const named = namedGoalsOf(request);
  const planFor = (goal: string) =>
    request.plans.find((plan) => plan.goal === goal);
  return {
    newPlans: named
      .filter(
        ({ goal }, index) =>
          planFor(goal) === undefined &&
          named.findIndex((other) => other.goal === goal) === index
      )
      .map(({ source, goal }) => ({ source, goal, ...fakeGoalNotesOf(goal) })),
    sameGoals: named.flatMap(({ source, goal }) => {
      const plan = planFor(goal);
      return plan === undefined ? [] : [{ source, plan: plan.id }];
    }),
    reached: request.ownerMessages
      .filter(({ text }) => text.startsWith(fakeReachedGoalPrefix))
      .flatMap(({ id, text }) => {
        const plan = planFor(text.slice(fakeReachedGoalPrefix.length));
        return plan === undefined ? [] : [{ plan: plan.id, evidence: id }];
      }),
  };
};

export const fakeGoalReviewMessage = (messages: ChatMessages) => ({
  role: "assistant",
  content: JSON.stringify(
    fakeGoalAnswerTo(
      decodeRequest(
        String(messages.find((message) => message.role === "user")?.content)
      )
    )
  ),
});
