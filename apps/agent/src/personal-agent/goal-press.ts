import { Effect, Option } from "effect";

import {
  goalPlanIdOfStopOfferId,
  questionIdOfKeepGoalOfferId,
  questionIdOfReachedOfferId,
} from "../channels/undo-offer.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { AgentStorage } from "./agent-storage.ts";
import { Conversation } from "./conversation.ts";

export const stoppedGoalPressNotice = "Stopped";

export const alreadyEndedGoalPressNotice = "This plan already ended";

export const reachedGoalPressNotice = "Done. Well done!";

export const keptGoalPressNotice = "Going on";

export const closedGoalQuestionPressNotice = "This question is closed";

const recordTap = Effect.fnUntraced(function* recordTap(
  eventId: string,
  content: string
) {
  yield* (yield* Conversation).append({
    eventId,
    recordedAs: `${eventId}:goal-plan`,
    rows: [
      {
        kind: "receipt",
        message: { role: "assistant", content },
        trustLevel: "owner",
        sourceConnections: [],
      },
    ],
  });
});

const pressStopGoal = Effect.fnUntraced(function* pressStopGoal(
  eventId: string,
  goalPlanId: string
) {
  const { database } = yield* AgentStorage;
  const plans = yield* GoalPlans;
  const ended = yield* database.transaction(() =>
    plans
      .end(goalPlanId, "stopped", eventId)
      .pipe(
        Effect.tap((stopped) =>
          Option.isSome(stopped)
            ? recordTap(
                eventId,
                `(The Owner tapped Stop. Code ended the Goal Plan ${goalPlanId}. Make no new plan for this goal unless the Owner asks.)`
              )
            : Effect.void
        )
      )
  );
  return Option.isSome(ended)
    ? stoppedGoalPressNotice
    : alreadyEndedGoalPressNotice;
});

const pressGoalReached = Effect.fnUntraced(function* pressGoalReached(
  eventId: string,
  questionId: string
) {
  const { database } = yield* AgentStorage;
  const plans = yield* GoalPlans;
  const question = yield* plans.questions.stillOpen(questionId);
  if (Option.isNone(question)) {
    return closedGoalQuestionPressNotice;
  }
  const { goalPlanId } = question.value.plan;
  yield* database.transaction(() =>
    Effect.gen(function* recordGoalReachedEffect() {
      yield* plans.questions.answer(questionId, "done");
      yield* plans.end(goalPlanId, "reached", eventId);
      yield* recordTap(
        eventId,
        `(The Owner tapped Done. The goal of the Goal Plan ${goalPlanId} is reached, and code ended the plan.)`
      );
    })
  );
  return reachedGoalPressNotice;
});

const pressKeepGoal = Effect.fnUntraced(function* pressKeepGoal(
  eventId: string,
  questionId: string
) {
  const { database } = yield* AgentStorage;
  const { questions } = yield* GoalPlans;
  const question = yield* questions.stillOpen(questionId);
  if (Option.isNone(question)) {
    return closedGoalQuestionPressNotice;
  }
  yield* database.transaction(() =>
    questions
      .answer(questionId, "keep_going")
      .pipe(
        Effect.andThen(
          recordTap(
            eventId,
            `(The Owner tapped Keep going. The Goal Plan ${question.value.plan.goalPlanId} goes on. Do not ask again if this goal is reached.)`
          )
        )
      )
  );
  return keptGoalPressNotice;
});

export const goalPressOf = (eventId: string, offerId: string) =>
  goalPlanIdOfStopOfferId(offerId).pipe(
    Option.map((goalPlanId) => pressStopGoal(eventId, goalPlanId)),
    Option.orElse(() =>
      Option.map(questionIdOfReachedOfferId(offerId), (questionId) =>
        pressGoalReached(eventId, questionId)
      )
    ),
    Option.orElse(() =>
      Option.map(questionIdOfKeepGoalOfferId(offerId), (questionId) =>
        pressKeepGoal(eventId, questionId)
      )
    )
  );
