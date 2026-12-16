import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { isSaidInOwnWords } from "../personal-agent/own-words.ts";
import { profileEntries } from "../personal-agent/storage-schema.ts";
import { goalPlanQuestions, goalPlans } from "./goal-plan-schema.ts";
import type { GoalPlanChange } from "./goal-plan-values.ts";
import { contentOfPlan } from "./goal-plan.ts";
import type { GoalPlan, GoalPlanContent, PlanNotes } from "./goal-plan.ts";
import { makeGoalQuestions } from "./goal-questions.ts";
import { isSameGoal } from "./same-goal.ts";

export interface NewGoalPlan {
  readonly goal: string;
  readonly notes: PlanNotes;
  readonly notesTrustLevel: TrustLevel;
  readonly routineIds: readonly string[];
  readonly profileEntryIds: readonly string[];
  readonly sourceEventId: string;
  readonly eventId: string;
}

export interface GoalPlanEdit {
  readonly goalPlanId: string;
  readonly content: Partial<GoalPlanContent>;
  readonly change: GoalPlanChange;
  readonly eventId: string;
}

export interface ChangedGoalPlan {
  readonly before: GoalPlan;
  readonly plan: GoalPlan;
}

export interface GoalPlanRestore {
  readonly goalPlanId: string;
  readonly version: number;
  readonly earlier: GoalPlanContent;
  readonly eventId: string;
}

const toGoalPlan = (row: typeof goalPlans.$inferSelect): GoalPlan => ({
  goalPlanId: row.goalPlanId,
  goal: row.goal,
  why: row.why,
  doneWhen: row.doneWhen,
  nextStep: row.nextStep,
  billyCan: row.billyCan,
  notesTrustLevel: row.notesTrustLevel,
  routineIds: row.routineIds,
  profileEntryIds: row.profileEntryIds,
  state: row.state,
  ...(row.endReason === null ? {} : { endReason: row.endReason }),
  version: row.version,
  createdAt: row.createdAt,
  changedAt: row.changedAt,
});

const contentAfter = (
  before: GoalPlanContent,
  { endReason, ...content }: Partial<GoalPlanContent>
): GoalPlanContent => {
  const { endReason: earlierReason, ...kept } = contentOfPlan(before);
  const after = { ...kept, ...content };
  const reason = endReason ?? earlierReason;
  return after.state === "ended" && reason !== undefined
    ? { ...after, endReason: reason }
    : after;
};

const changesWhatDoneMeans = (
  before: GoalPlanContent,
  after: GoalPlanContent
) => before.goal !== after.goal || before.doneWhen !== after.doneWhen;

const makeGoalPlans = Effect.fnUntraced(function* makeGoalPlans(
  ownerId: OwnerId
) {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;

  const list = database
    .select()
    .from(goalPlans)
    .where(eq(goalPlans.ownerId, ownerId))
    .orderBy(asc(goalPlans.createdAt), asc(goalPlans.goalPlanId))
    .pipe(Effect.map((rows) => rows.map(toGoalPlan)));

  const byId = Effect.fnUntraced(function* byId(goalPlanId: string) {
    const [row] = yield* database
      .select()
      .from(goalPlans)
      .where(
        and(
          eq(goalPlans.ownerId, ownerId),
          eq(goalPlans.goalPlanId, goalPlanId)
        )
      );
    return Option.map(Option.fromUndefinedOr(row), toGoalPlan);
  });

  const writeNew = Effect.fnUntraced(function* writeNew({
    goal,
    notes,
    notesTrustLevel,
    routineIds,
    profileEntryIds,
    sourceEventId,
    eventId,
  }: NewGoalPlan) {
    const now = DateTime.formatIso(yield* DateTime.now);
    const row = {
      goalPlanId: crypto.randomUUID(),
      ownerId,
      goal,
      ...notes,
      notesTrustLevel,
      routineIds,
      profileEntryIds,
      sourceEventId,
      state: "active" as const,
      endReason: null,
      version: 1,
      createdAt: now,
      changedAt: now,
      briefEventId: null,
      shownAt: null,
    };
    yield* database.insert(goalPlans).values(row);
    yield* journal.append({
      _tag: "GoalPlanStarted",
      eventId,
      goalPlanId: row.goalPlanId,
    });
    return toGoalPlan(row);
  });

  const start = (request: NewGoalPlan) =>
    database.transaction(() =>
      Effect.gen(function* startEffect() {
        const existing = (yield* list).find(({ goal }) =>
          isSameGoal(goal, request.goal)
        );
        return existing === undefined
          ? { plan: yield* writeNew(request), alreadyPlanned: false }
          : { plan: existing, alreadyPlanned: true };
      })
    );

  const edit = ({ goalPlanId, content, change, eventId }: GoalPlanEdit) =>
    database.transaction(() =>
      Effect.gen(function* editEffect() {
        const before = yield* byId(goalPlanId);
        if (Option.isNone(before)) {
          return Option.none<ChangedGoalPlan>();
        }
        const after = contentAfter(before.value, content);
        const [row] = yield* database
          .update(goalPlans)
          .set({
            ...after,
            endReason: after.endReason ?? null,
            version: before.value.version + 1,
            changedAt: DateTime.formatIso(yield* DateTime.now),
          })
          .where(eq(goalPlans.goalPlanId, goalPlanId))
          .returning();
        if (changesWhatDoneMeans(before.value, after)) {
          yield* database
            .delete(goalPlanQuestions)
            .where(eq(goalPlanQuestions.goalPlanId, goalPlanId));
        }
        yield* journal.append({
          _tag: "GoalPlanChanged",
          eventId,
          goalPlanId,
          change,
        });
        return Option.map(Option.fromUndefinedOr(row), (changed) => ({
          before: before.value,
          plan: toGoalPlan(changed),
        }));
      })
    );

  const end = Effect.fnUntraced(function* end(
    goalPlanId: string,
    endReason: "reached" | "stopped",
    eventId: string
  ) {
    const plan = yield* byId(goalPlanId);
    return Option.isNone(plan) || plan.value.state === "ended"
      ? Option.none<ChangedGoalPlan>()
      : yield* edit({
          goalPlanId,
          content: { state: "ended", endReason },
          change: endReason,
          eventId,
        });
  });

  const isUnchangedSince = ({
    goalPlanId,
    version,
  }: Pick<GoalPlanRestore, "goalPlanId" | "version">) =>
    byId(goalPlanId).pipe(
      Effect.map(Option.exists((plan) => plan.version === version))
    );

  const restoreIfUnchanged = Effect.fnUntraced(function* restoreIfUnchanged({
    earlier,
    eventId,
    ...changed
  }: GoalPlanRestore) {
    return (
      (yield* isUnchangedSince(changed)) &&
      Option.isSome(
        yield* edit({
          goalPlanId: changed.goalPlanId,
          content: earlier,
          change: "put_back",
          eventId,
        })
      )
    );
  });

  const linkProfileEntry = Effect.fnUntraced(function* linkProfileEntry(
    goalPlanId: string,
    entryId: string
  ) {
    const plan = yield* byId(goalPlanId);
    if (Option.isNone(plan)) {
      return;
    }
    yield* database
      .update(goalPlans)
      .set({
        profileEntryIds: [...new Set([...plan.value.profileEntryIds, entryId])],
      })
      .where(eq(goalPlans.goalPlanId, goalPlanId));
  });

  const isInOwnersWords = Effect.fnUntraced(function* isInOwnersWords(
    goal: string
  ) {
    if (yield* isSaidInOwnWords(database, goal)) {
      return true;
    }
    const facts = yield* database
      .select({ entryId: profileEntries.entryId })
      .from(profileEntries)
      .where(
        and(
          eq(profileEntries.ownerId, ownerId),
          eq(profileEntries.kind, "fact"),
          sql`instr(lower(${profileEntries.text}), lower(${goal})) > 0`
        )
      )
      .limit(1);
    return facts.length > 0;
  });

  const planForBrief = Effect.fnUntraced(function* planForBrief(
    briefEventId: string
  ) {
    const rows = yield* database
      .update(goalPlans)
      .set({ briefEventId })
      .where(and(isNull(goalPlans.shownAt), ne(goalPlans.state, "ended")))
      .returning({ goalPlanId: goalPlans.goalPlanId });
    return rows.length;
  });

  const newPlansOfBrief = (briefEventId: string) =>
    database
      .select()
      .from(goalPlans)
      .where(
        and(
          eq(goalPlans.ownerId, ownerId),
          eq(goalPlans.briefEventId, briefEventId),
          ne(goalPlans.state, "ended")
        )
      )
      .orderBy(asc(goalPlans.createdAt), asc(goalPlans.goalPlanId))
      .pipe(Effect.map((rows) => rows.map(toGoalPlan)));

  const recordShown = Effect.fnUntraced(function* recordShown(
    briefEventId: string
  ) {
    yield* database
      .update(goalPlans)
      .set({ shownAt: DateTime.formatIso(yield* DateTime.now) })
      .where(
        and(eq(goalPlans.briefEventId, briefEventId), isNull(goalPlans.shownAt))
      );
  });

  const plannedProfileEntryIds = list.pipe(
    Effect.map(
      (plans) =>
        new Set(plans.flatMap(({ profileEntryIds }) => profileEntryIds))
    )
  );

  return {
    list,
    byId,
    plannedProfileEntryIds,
    isInOwnersWords,
    start,
    edit,
    end,
    isUnchangedSince,
    restoreIfUnchanged,
    linkProfileEntry,
    planForBrief,
    newPlansOfBrief,
    recordShown,
    questions: makeGoalQuestions({ database, journal, byId }),
  };
});

export class GoalPlans extends Context.Service<
  GoalPlans,
  Effect.Success<ReturnType<typeof makeGoalPlans>>
>()("GoalPlans") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(GoalPlans, makeGoalPlans(ownerId));
}
