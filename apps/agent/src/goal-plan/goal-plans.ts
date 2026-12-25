import { and, asc, eq, isNull, ne, notInArray, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { kindsStoppedBy } from "../goal-lesson/help-rule.ts";
import type { HelpRule } from "../goal-lesson/help-rule.ts";
import { stopHelpByOwner } from "../goal-lesson/stop-help.ts";
import { dropWatchSuggestionsOf } from "../goal-watch/goal-watch-rows.ts";
import { Journal } from "../journal/journal.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { isSaidInOwnWords } from "../personal-agent/own-words.ts";
import { profileEntries } from "../personal-agent/storage-schema.ts";
import { closePlannedJobsOf } from "../planned-job/close-planned-jobs.ts";
import {
  dropWaitingPauseLines,
  endGoalBackOff,
} from "../quiet-look/goal-back-off.ts";
import { toGoalPlan } from "./goal-plan-row.ts";
import { goalPlanQuestions, goalPlans } from "./goal-plan-schema.ts";
import type {
  GoalPlanChange,
  GoalPlanEndReason,
  GoalPlanStarter,
  GoalWebSearchRule,
} from "./goal-plan-values.ts";
import { contentOfPlan } from "./goal-plan.ts";
import type { GoalPlan, GoalPlanContent, PlanNotes } from "./goal-plan.ts";
import { makeGoalQuestions } from "./goal-questions.ts";
import {
  mayNotUseWebSearch,
  mayUseWebSearch,
  webSearchAfterEdit,
  webSearchAfterPutBack,
} from "./goal-web-search.ts";
import { isSameGoal } from "./same-goal.ts";

export interface NewGoalPlan {
  readonly goal: string;
  readonly notes: PlanNotes;
  readonly notesTrustLevel: TrustLevel;
  readonly routineIds: readonly string[];
  readonly profileEntryIds: readonly string[];
  readonly sourceEventId: string;
  readonly startedBy: GoalPlanStarter;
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

const contentAfter = (
  before: GoalPlanContent,
  { endReason, webSearch: _webSearch, ...content }: Partial<GoalPlanContent>,
  webSearch: GoalWebSearchRule | undefined
): GoalPlanContent => {
  const {
    endReason: earlierReason,
    webSearch: _earlierWebSearch,
    ...kept
  } = contentOfPlan(before);
  const after = {
    ...kept,
    ...content,
    ...(webSearch === undefined ? {} : { webSearch }),
  };
  const reason = endReason ?? earlierReason;
  return after.state === "ended" && reason !== undefined
    ? { ...after, endReason: reason }
    : after;
};

const changesByOwner: ReadonlySet<GoalPlanChange> = new Set([
  "changed",
  "continued",
  "put_back",
]);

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
    .orderBy(asc(goalPlans.createdAt), asc(sql`rowid`))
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
    startedBy,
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
      startedBy,
      state: "active" as const,
      endReason: null,
      version: 1,
      createdAt: now,
      changedAt: now,
      briefEventId: null,
      shownAt: null,
      webSearch: null,
      helpRules: [],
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

  const writeEdit = (
    { goalPlanId, content, change, eventId }: GoalPlanEdit,
    webSearchAfter: (before: GoalPlan) => GoalWebSearchRule | undefined,
    helpRules: readonly HelpRule[] | undefined
  ) =>
    database.transaction(() =>
      Effect.gen(function* writeEditEffect() {
        const before = yield* byId(goalPlanId);
        if (Option.isNone(before)) {
          return Option.none<ChangedGoalPlan>();
        }
        const after = contentAfter(
          before.value,
          content,
          webSearchAfter(before.value)
        );
        const [row] = yield* database
          .update(goalPlans)
          .set({
            ...after,
            endReason: after.endReason ?? null,
            webSearch: after.webSearch ?? null,
            ...(helpRules === undefined ? {} : { helpRules }),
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
        if (changesByOwner.has(change)) {
          yield* endGoalBackOff(database, goalPlanId);
        }
        if (after.state === "active") {
          yield* dropWaitingPauseLines(database, goalPlanId);
        }
        if (
          after.state !== "active" ||
          !mayUseWebSearch(after.webSearch) ||
          changesWhatDoneMeans(before.value, after)
        ) {
          yield* dropWatchSuggestionsOf(database, goalPlanId);
        }
        if (
          after.state !== "active" ||
          mayNotUseWebSearch(after.webSearch) ||
          changesWhatDoneMeans(before.value, after)
        ) {
          yield* closePlannedJobsOf(database, goalPlanId);
        }
        yield* stopHelpByOwner(
          database,
          goalPlanId,
          kindsStoppedBy(before.value.helpRules, helpRules)
        );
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

  const edit = (request: GoalPlanEdit) =>
    writeEdit(
      request,
      (before) => webSearchAfterEdit(before, request.content),
      request.content.helpRules
    );

  const recordWebSearchRule = (
    { goalPlanId, goal }: Pick<GoalPlan, "goalPlanId" | "goal">,
    webSearch: GoalWebSearchRule
  ) =>
    database
      .update(goalPlans)
      .set({ webSearch })
      .where(
        and(eq(goalPlans.goalPlanId, goalPlanId), eq(goalPlans.goal, goal))
      )
      .pipe(Effect.asVoid);

  const end = Effect.fnUntraced(function* end(
    goalPlanId: string,
    endReason: GoalPlanEndReason,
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
        yield* writeEdit(
          {
            goalPlanId: changed.goalPlanId,
            content: earlier,
            change: "put_back",
            eventId,
          },
          (before) => webSearchAfterPutBack(before, earlier),
          earlier.helpRules ?? []
        )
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
    briefEventId: string,
    exceptGoalPlanIds: readonly string[]
  ) {
    const rows = yield* database
      .update(goalPlans)
      .set({ briefEventId })
      .where(
        and(
          eq(goalPlans.startedBy, "night_review"),
          isNull(goalPlans.shownAt),
          ne(goalPlans.state, "ended"),
          notInArray(goalPlans.goalPlanId, [...exceptGoalPlanIds])
        )
      )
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
      .orderBy(asc(goalPlans.createdAt), asc(sql`rowid`))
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
    recordWebSearchRule,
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
