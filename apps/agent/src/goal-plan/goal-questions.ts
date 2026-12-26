import { and, asc, eq, isNull, notInArray } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { Journal } from "../journal/journal.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { goalPlanQuestions, goalPlans } from "./goal-plan-schema.ts";
import type { goalQuestionAnswers } from "./goal-plan-values.ts";
import type { GoalPlan } from "./goal-plan.ts";

export interface GoalQuestion {
  readonly questionId: string;
  readonly plan: GoalPlan;
}

interface GoalQuestionServices {
  readonly database: AgentStorage["Service"]["database"];
  readonly journal: Journal["Service"];
  readonly byId: (
    goalPlanId: string
  ) => Effect.Effect<Option.Option<GoalPlan>, unknown>;
}

export const makeGoalQuestions = ({
  database,
  journal,
  byId,
}: GoalQuestionServices) => {
  const open = Effect.fnUntraced(function* open(
    goalPlanId: string,
    evidenceId: string
  ) {
    const waiting = yield* database
      .select({ questionId: goalPlanQuestions.questionId })
      .from(goalPlanQuestions)
      .where(
        and(
          eq(goalPlanQuestions.goalPlanId, goalPlanId),
          isNull(goalPlanQuestions.askedAt)
        )
      );
    if (waiting.length > 0) {
      return false;
    }
    const opened = yield* database
      .insert(goalPlanQuestions)
      .values({
        questionId: crypto.randomUUID(),
        goalPlanId,
        evidenceId,
        openedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .onConflictDoNothing()
      .returning();
    return opened.length > 0;
  });

  const withPlan = Effect.fnUntraced(function* withPlan(
    row: typeof goalPlanQuestions.$inferSelect | undefined
  ) {
    if (row === undefined) {
      return Option.none<GoalQuestion>();
    }
    return (yield* byId(row.goalPlanId).pipe(Effect.orDie)).pipe(
      Option.map((plan): GoalQuestion => ({
        questionId: row.questionId,
        plan,
      }))
    );
  });

  const planForBrief = Effect.fnUntraced(function* planForBrief(
    briefEventId: string,
    exceptGoalPlanIds: readonly string[]
  ) {
    const [next] = yield* database
      .select({ questionId: goalPlanQuestions.questionId })
      .from(goalPlanQuestions)
      .innerJoin(
        goalPlans,
        eq(goalPlans.goalPlanId, goalPlanQuestions.goalPlanId)
      )
      .where(
        and(
          isNull(goalPlanQuestions.askedAt),
          eq(goalPlans.state, "active"),
          notInArray(goalPlans.goalPlanId, [...exceptGoalPlanIds])
        )
      )
      .orderBy(asc(goalPlanQuestions.openedAt))
      .limit(1);
    if (next === undefined) {
      return false;
    }
    yield* database
      .update(goalPlanQuestions)
      .set({ briefEventId })
      .where(eq(goalPlanQuestions.questionId, next.questionId));
    return true;
  });

  const ofBrief = Effect.fnUntraced(function* ofBrief(briefEventId: string) {
    const [row] = yield* database
      .select()
      .from(goalPlanQuestions)
      .where(eq(goalPlanQuestions.briefEventId, briefEventId));
    return yield* withPlan(row);
  });

  const stillOpen = Effect.fnUntraced(function* stillOpen(questionId: string) {
    const [row] = yield* database
      .select()
      .from(goalPlanQuestions)
      .where(
        and(
          eq(goalPlanQuestions.questionId, questionId),
          isNull(goalPlanQuestions.answer)
        )
      );
    return (yield* withPlan(row)).pipe(
      Option.filter(({ plan }) => plan.state !== "ended")
    );
  });

  const recordAsked = (briefEventId: string) =>
    database.transaction(() =>
      Effect.gen(function* recordAskedEffect() {
        const asked = yield* database
          .update(goalPlanQuestions)
          .set({ askedAt: DateTime.formatIso(yield* DateTime.now) })
          .where(
            and(
              eq(goalPlanQuestions.briefEventId, briefEventId),
              isNull(goalPlanQuestions.askedAt)
            )
          )
          .returning({ goalPlanId: goalPlanQuestions.goalPlanId });
        for (const { goalPlanId } of asked) {
          yield* journal.append({
            _tag: "GoalPlanQuestionAsked",
            eventId: briefEventId,
            goalPlanId,
          });
        }
      })
    );

  const answer = (
    questionId: string,
    given: (typeof goalQuestionAnswers)[number]
  ) =>
    database
      .update(goalPlanQuestions)
      .set({ answer: given })
      .where(eq(goalPlanQuestions.questionId, questionId))
      .pipe(Effect.asVoid);

  const askedEvidenceIds = (goalPlanId: string) =>
    database
      .select({ evidenceId: goalPlanQuestions.evidenceId })
      .from(goalPlanQuestions)
      .where(eq(goalPlanQuestions.goalPlanId, goalPlanId))
      .pipe(Effect.map((rows) => rows.map(({ evidenceId }) => evidenceId)));

  return {
    open,
    planForBrief,
    ofBrief,
    stillOpen,
    recordAsked,
    answer,
    askedEvidenceIds,
  };
};
