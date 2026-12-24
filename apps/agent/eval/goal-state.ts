import { and, asc, eq } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import { notUsefulBeforeStop } from "../src/goal-lesson/goal-lesson-values.ts";
import type { SelfStartedKind } from "../src/goal-lesson/goal-lesson-values.ts";
import { GoalPlans } from "../src/goal-plan/goal-plans.ts";
import { Journal } from "../src/journal/journal.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { deliveryStateOf } from "../src/personal-agent/delivery.ts";
import {
  inboxEvents,
  schedules,
} from "../src/personal-agent/storage-schema.ts";
import { GoalHelps } from "../src/quiet-look/goal-helps.ts";
import {
  goalHelps as storedGoalHelps,
  quietLooks,
} from "../src/quiet-look/quiet-look-schema.ts";
import { reminderChecks } from "../src/reminder-check/reminder-check-schema.ts";
import type {
  AgentState,
  ObservedGoalPlan,
  ObservedQuietLook,
  ObservedReminder,
  SeedGoal,
} from "./eval-contract.ts";

const seedRejectedHelp = Effect.fnUntraced(function* seedRejectedHelp(
  goalPlanId: string,
  kind: SelfStartedKind,
  eventId: string
) {
  const { database } = yield* AgentStorage;
  const goalHelps = yield* GoalHelps;
  for (let piece = 1; piece <= notUsefulBeforeStop; piece += 1) {
    const { helpId } = yield* goalHelps.add({
      goalPlanId,
      lookEventId: `${eventId}-${kind}-${piece}`,
      kind: "result",
      selfStartedKind: kind,
      text: `${kind} ${piece} that the Owner did not want`,
      trustLevel: "untrusted",
      sourceIds: [],
      urgent: false,
    });
    const toldAt = DateTime.formatIso(yield* DateTime.now);
    yield* database
      .update(storedGoalHelps)
      .set({
        messageEventId: `${eventId}-brief-${kind}-${piece}`,
        toldAt,
        answer: "not_now",
        outcome: "answered",
        settledAt: toldAt,
      })
      .where(eq(storedGoalHelps.helpId, helpId));
    yield* goalHelps.recordLabel(helpId, "not_useful");
  }
});

export const seedGoals = Effect.fnUntraced(function* seedGoals(
  goals: readonly SeedGoal[],
  eventId: string
) {
  const goalPlans = yield* GoalPlans;
  yield* Effect.forEach(
    goals,
    Effect.fnUntraced(function* seedGoal({
      goal,
      notes,
      paused,
      rejectedHelp = [],
    }) {
      const {
        plan: { goalPlanId },
      } = yield* goalPlans.start({
        goal,
        notes,
        notesTrustLevel: "owner",
        routineIds: [],
        profileEntryIds: [],
        sourceEventId: eventId,
        startedBy: "owner",
        eventId,
      });
      yield* Effect.forEach(
        rejectedHelp,
        (kind) => seedRejectedHelp(goalPlanId, kind, eventId),
        { discard: true }
      );
      if (paused === true) {
        yield* goalPlans.edit({
          goalPlanId,
          content: { state: "paused" },
          change: "paused",
          eventId,
        });
      }
    }),
    { discard: true }
  );
});

const observeGoalPlans = Effect.gen(function* observeGoalPlansEffect() {
  const goalPlans = yield* GoalPlans;
  return (yield* goalPlans.list).map(
    ({ goal, state, why, doneWhen, nextStep, billyCan }): ObservedGoalPlan => ({
      goal,
      state,
      notes: { why, doneWhen, nextStep, billyCan },
    })
  );
});

const observeQuietLooks = Effect.gen(function* observeQuietLooksEffect() {
  const { database } = yield* AgentStorage;
  const looks = yield* database
    .select()
    .from(quietLooks)
    .orderBy(asc(quietLooks.startedAt));
  return yield* Effect.forEach(looks, ({ eventId, result }) =>
    deliveryStateOf(eventId).pipe(
      Effect.map((delivery): ObservedQuietLook => ({
        result,
        sentMessage: delivery._tag === "Sent",
      }))
    )
  );
});

const secondsBetween = (earlier: string, later: string) =>
  (DateTime.toEpochMillis(DateTime.makeUnsafe(later)) -
    DateTime.toEpochMillis(DateTime.makeUnsafe(earlier))) /
  1000;

const endingOfReminder = Effect.fnUntraced(function* endingOfReminder(
  eventId: string,
  dueAt: string
) {
  const entries = yield* (yield* Journal).readForEvent(eventId);
  if (entries.some(({ record }) => record._tag === "ReminderSkipped")) {
    return { ending: "skipped", secondsLate: null } as const;
  }
  const sent = entries.find(({ record }) => record._tag === "ReplySent");
  return sent === undefined
    ? ({ ending: "not_sent", secondsLate: null } as const)
    : ({
        ending: "delivered",
        secondsLate: secondsBetween(dueAt, sent.recordedAt),
      } as const);
});

const observeReminders = Effect.gen(function* observeRemindersEffect() {
  const { database } = yield* AgentStorage;
  const fired = yield* database
    .select({
      eventId: inboxEvents.eventId,
      dueAt: inboxEvents.dueAt,
      text: schedules.text,
      checkResult: reminderChecks.result,
    })
    .from(inboxEvents)
    .innerJoin(schedules, eq(schedules.scheduleId, inboxEvents.scheduleId))
    .leftJoin(
      reminderChecks,
      and(
        eq(reminderChecks.scheduleId, inboxEvents.scheduleId),
        eq(reminderChecks.dueAt, inboxEvents.dueAt)
      )
    )
    .where(eq(schedules.action, "send_text"))
    .orderBy(asc(inboxEvents.sequence));
  return yield* Effect.forEach(fired, ({ eventId, dueAt, text, checkResult }) =>
    endingOfReminder(eventId, dueAt ?? "").pipe(
      Effect.map((ending): ObservedReminder => ({
        text,
        checkResult,
        ...ending,
      }))
    )
  );
});

export const observeGoals = Effect.gen(function* observeGoalsEffect() {
  return {
    goalPlans: yield* observeGoalPlans,
    quietLooks: yield* observeQuietLooks,
    reminders: yield* observeReminders,
  } satisfies Pick<AgentState, "goalPlans" | "quietLooks" | "reminders">;
});
