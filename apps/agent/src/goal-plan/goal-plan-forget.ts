import { eq, inArray } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { profileEntries } from "../personal-agent/storage-schema.ts";
import { goalHelps } from "../quiet-look/quiet-look-schema.ts";
import { goalPlans } from "./goal-plan-schema.ts";
import { textNamesGoal } from "./same-goal.ts";

export const goalPlanIdsOfProfileEntries = Effect.fnUntraced(
  function* goalPlanIdsOfProfileEntries(profileEntryIds: readonly string[]) {
    if (profileEntryIds.length === 0) {
      return [];
    }
    const { database } = yield* AgentStorage;
    const facts = yield* database
      .select({ text: profileEntries.text })
      .from(profileEntries)
      .where(inArray(profileEntries.entryId, [...profileEntryIds]));
    const plans = yield* database
      .select({
        goalPlanId: goalPlans.goalPlanId,
        goal: goalPlans.goal,
        linkedEntryIds: goalPlans.profileEntryIds,
      })
      .from(goalPlans);
    return plans
      .filter(
        ({ goal, linkedEntryIds }) =>
          linkedEntryIds.some((entryId) => profileEntryIds.includes(entryId)) ||
          facts.some(({ text }) => textNamesGoal(text, goal))
      )
      .map(({ goalPlanId }) => goalPlanId);
  }
);

export const turnEventIdsOfGoalPlans = Effect.fnUntraced(
  function* turnEventIdsOfGoalPlans(goalPlanIds: readonly string[]) {
    if (goalPlanIds.length === 0) {
      return [];
    }
    const { database } = yield* AgentStorage;
    const plans = yield* database
      .select({
        sourceEventId: goalPlans.sourceEventId,
        briefEventId: goalPlans.briefEventId,
        shownAt: goalPlans.shownAt,
      })
      .from(goalPlans)
      .where(inArray(goalPlans.goalPlanId, [...goalPlanIds]));
    return [
      ...new Set(
        plans.flatMap(({ sourceEventId, briefEventId, shownAt }) =>
          shownAt === null || briefEventId === null
            ? [sourceEventId]
            : [sourceEventId, briefEventId]
        )
      ),
    ];
  }
);

export const turnEventIdsOfGoalHelps = Effect.fnUntraced(
  function* turnEventIdsOfGoalHelps(recordIds: readonly string[]) {
    const { database } = yield* AgentStorage;
    const helps = yield* database
      .select({
        goalPlanId: goalHelps.goalPlanId,
        sourceIds: goalHelps.sourceIds,
        triggerId: goalHelps.triggerId,
        messageEventId: goalHelps.messageEventId,
        toldAt: goalHelps.toldAt,
        answerEventId: goalHelps.answerEventId,
      })
      .from(goalHelps);
    return helps
      .filter(({ goalPlanId, sourceIds, triggerId }) =>
        [goalPlanId, triggerId, ...sourceIds].some(
          (id) => id !== null && recordIds.includes(id)
        )
      )
      .flatMap(({ messageEventId, toldAt, answerEventId }) =>
        [toldAt === null ? null : messageEventId, answerEventId].filter(
          (eventId) => eventId !== null
        )
      );
  }
);

export const unlinkRoutinesFromGoalPlans = Effect.fnUntraced(
  function* unlinkRoutinesFromGoalPlans(routineIds: readonly string[]) {
    if (routineIds.length === 0) {
      return;
    }
    const { database } = yield* AgentStorage;
    const plans = yield* database
      .select({
        goalPlanId: goalPlans.goalPlanId,
        linked: goalPlans.routineIds,
      })
      .from(goalPlans);
    for (const { goalPlanId, linked } of plans) {
      const kept = linked.filter(
        (routineId) => !routineIds.includes(routineId)
      );
      if (kept.length < linked.length) {
        yield* database
          .update(goalPlans)
          .set({ routineIds: kept })
          .where(eq(goalPlans.goalPlanId, goalPlanId));
      }
    }
  }
);
