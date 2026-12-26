import { and, asc, eq, isNull, lt, ne, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { goalPlans } from "../goal-plan/goal-plan-schema.ts";
import {
  endSuggestedWatchFromNow,
  markWatchSuggested,
} from "../goal-watch/goal-watch-rows.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { proactiveMessages } from "../proactive/proactive-schema.ts";
import { makeGoalHelpLabels } from "./goal-help-labels.ts";
import { asksOwner, goalHelpOfRow } from "./goal-help.ts";
import type { GoalHelp, NewGoalHelp } from "./goal-help.ts";
import { goalHelps } from "./quiet-look-schema.ts";
import { daysHelpWaitsForBrief } from "./quiet-look-values.ts";
import type { GoalHelpAnswer, GoalHelpOutcome } from "./quiet-look-values.ts";

const oldestFirst = [asc(goalHelps.createdAt), asc(sql`goal_helps.rowid`)];

const makeGoalHelps = Effect.gen(function* makeGoalHelpsEffect() {
  const { database } = yield* AgentStorage;

  const add = Effect.fnUntraced(function* add({
    result,
    calendarEvent,
    triggerId,
    selfStartedKind,
    ...help
  }: NewGoalHelp) {
    const row = {
      ...help,
      helpId: crypto.randomUUID(),
      result: result ?? null,
      calendarEvent: calendarEvent ?? null,
      triggerId: triggerId ?? null,
      createdAt: DateTime.formatIso(yield* DateTime.now),
      messageEventId: null,
      toldAt: null,
      answer: null,
      answerEventId: null,
      outcome: null,
      settledAt: null,
      selfStartedKind: selfStartedKind ?? null,
      label: null,
      labelledAt: null,
    };
    yield* database.insert(goalHelps).values(row);
    if (help.kind === "watch") {
      yield* markWatchSuggested(database, help.lookEventId);
    }
    return goalHelpOfRow(row);
  });

  const byId = (helpId: string) =>
    database
      .select()
      .from(goalHelps)
      .where(eq(goalHelps.helpId, helpId))
      .pipe(
        Effect.map(([row]) =>
          Option.map(Option.fromUndefinedOr(row), goalHelpOfRow)
        )
      );

  const all = database
    .select()
    .from(goalHelps)
    .orderBy(...oldestFirst)
    .pipe(Effect.map((rows) => rows.map(goalHelpOfRow)));

  const ofMessage = (messageEventId: string) =>
    database
      .select()
      .from(goalHelps)
      .where(eq(goalHelps.messageEventId, messageEventId))
      .orderBy(...oldestFirst)
      .pipe(Effect.map((rows) => rows.map(goalHelpOfRow)));

  const tellIn = (helpId: string, messageEventId: string) =>
    database
      .update(goalHelps)
      .set({ messageEventId })
      .where(and(eq(goalHelps.helpId, helpId), isNull(goalHelps.toldAt)))
      .pipe(Effect.asVoid);

  const waitingForBrief = database
    .select({ help: goalHelps })
    .from(goalHelps)
    .innerJoin(goalPlans, eq(goalPlans.goalPlanId, goalHelps.goalPlanId))
    .where(
      and(
        isNull(goalHelps.toldAt),
        isNull(goalHelps.outcome),
        sql`${goalPlans.state} = CASE WHEN ${goalHelps.kind} = 'plan_paused' THEN 'paused' ELSE 'active' END`
      )
    )
    .orderBy(...oldestFirst)
    .pipe(Effect.map((rows) => rows.map(({ help }) => goalHelpOfRow(help))));

  const planForBrief = Effect.fnUntraced(function* planForBrief(
    briefEventId: string,
    {
      mayAsk,
      exceptGoalPlanIds,
    }: {
      readonly mayAsk: boolean;
      readonly exceptGoalPlanIds: readonly string[];
    }
  ) {
    const waiting = (yield* waitingForBrief).filter(
      ({ goalPlanId }) => !exceptGoalPlanIds.includes(goalPlanId)
    );
    const questions = waiting.filter(asksOwner);
    const question = mayAsk
      ? (questions.find(
          ({ messageEventId }) => messageEventId === briefEventId
        ) ?? questions[0])
      : undefined;
    const told = waiting.filter(
      (help) => !asksOwner(help) || help === question
    );
    for (const { helpId, triggerId } of told) {
      yield* tellIn(helpId, briefEventId);
      if (triggerId !== undefined) {
        yield* endSuggestedWatchFromNow(database, triggerId);
      }
    }
    return told;
  });

  const recordWebSearchAsked = (goalPlanId: string) =>
    database
      .update(goalPlans)
      .set({ webSearch: "asked" })
      .where(
        and(
          eq(goalPlans.goalPlanId, goalPlanId),
          eq(goalPlans.webSearch, "ask_first")
        )
      );

  const recordTold = Effect.fnUntraced(function* recordTold(
    messageEventId: string
  ) {
    const told = yield* database
      .update(goalHelps)
      .set({ toldAt: DateTime.formatIso(yield* DateTime.now) })
      .where(
        and(
          eq(goalHelps.messageEventId, messageEventId),
          isNull(goalHelps.toldAt)
        )
      )
      .returning({
        kind: goalHelps.kind,
        goalPlanId: goalHelps.goalPlanId,
        lookEventId: goalHelps.lookEventId,
      });
    for (const { kind, goalPlanId, lookEventId } of told) {
      if (kind === "web_search") {
        yield* recordWebSearchAsked(goalPlanId);
      }
      if (kind === "watch") {
        yield* markWatchSuggested(database, lookEventId);
      }
    }
  });

  const leaveForBrief = (messageEventId: string) =>
    database
      .update(goalHelps)
      .set({ messageEventId: null })
      .where(
        and(
          eq(goalHelps.messageEventId, messageEventId),
          isNull(goalHelps.toldAt)
        )
      )
      .pipe(Effect.asVoid);

  const untoldMessageEventIds = database
    .selectDistinct({ eventId: goalHelps.messageEventId })
    .from(goalHelps)
    .where(
      and(
        isNull(goalHelps.toldAt),
        sql`${goalHelps.messageEventId} IS NOT NULL`
      )
    )
    .pipe(
      Effect.map((rows) =>
        rows.flatMap(({ eventId }) => (eventId === null ? [] : [eventId]))
      )
    );

  const answer = Effect.fnUntraced(function* answer(
    helpId: string,
    given: GoalHelpAnswer,
    answerEventId: string
  ) {
    yield* database
      .update(goalHelps)
      .set({
        answer: given,
        answerEventId,
        outcome: "answered",
        settledAt: DateTime.formatIso(yield* DateTime.now),
      })
      .where(and(eq(goalHelps.helpId, helpId), isNull(goalHelps.answer)));
  });

  const settle = (
    { helpId }: GoalHelp,
    outcome: GoalHelpOutcome,
    settledAt: string
  ) =>
    database
      .update(goalHelps)
      .set({ outcome, settledAt })
      .where(and(eq(goalHelps.helpId, helpId), isNull(goalHelps.outcome)));

  const settleTold = Effect.fnUntraced(function* settleTold(
    responseWindowMillis: number
  ) {
    const now = yield* DateTime.now;
    const told = yield* database
      .select({
        help: goalHelps,
        outcome: proactiveMessages.outcome,
        windowEndsAt: proactiveMessages.windowEndsAt,
      })
      .from(goalHelps)
      .leftJoin(
        proactiveMessages,
        eq(proactiveMessages.eventId, goalHelps.messageEventId)
      )
      .where(
        and(isNull(goalHelps.outcome), sql`${goalHelps.toldAt} IS NOT NULL`)
      );
    for (const { help: row, outcome, windowEndsAt } of told) {
      const help = goalHelpOfRow(row);
      if (outcome !== null) {
        yield* settle(
          help,
          outcome === "ignored" ? "ignored" : "answered",
          outcome === "ignored" && windowEndsAt !== null
            ? windowEndsAt
            : DateTime.formatIso(now)
        );
      } else if (
        windowEndsAt === null &&
        DateTime.isLessThan(
          DateTime.add(DateTime.makeUnsafe(row.toldAt ?? row.createdAt), {
            milliseconds: responseWindowMillis,
          }),
          now
        )
      ) {
        yield* settle(help, "passed", DateTime.formatIso(now));
      }
    }
  });

  const dropStale = Effect.gen(function* dropStaleEffect() {
    const now = yield* DateTime.now;
    yield* database
      .update(goalHelps)
      .set({ outcome: "passed", settledAt: DateTime.formatIso(now) })
      .where(
        and(
          isNull(goalHelps.toldAt),
          isNull(goalHelps.outcome),
          ne(goalHelps.kind, "plan_paused"),
          lt(
            goalHelps.createdAt,
            DateTime.formatIso(
              DateTime.subtract(now, { days: daysHelpWaitsForBrief })
            )
          )
        )
      );
  });

  const settleOutcomes = (responseWindowMillis: number) =>
    settleTold(responseWindowMillis).pipe(Effect.andThen(dropStale));

  return {
    add,
    byId,
    all,
    ofMessage,
    tellIn,
    planForBrief,
    recordTold,
    leaveForBrief,
    untoldMessageEventIds,
    answer,
    settleOutcomes,
    ...makeGoalHelpLabels(database),
  };
});

export class GoalHelps extends Context.Service<
  GoalHelps,
  Effect.Success<typeof makeGoalHelps>
>()("GoalHelps") {
  static readonly layer = Layer.effect(GoalHelps, makeGoalHelps);
}
