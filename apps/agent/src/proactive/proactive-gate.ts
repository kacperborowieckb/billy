import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Journal } from "../journal/journal.ts";
import { Notes } from "../notes/notes.ts";
import { selfStartedBudgetToday } from "../personal-agent/self-started-budget.ts";
import type { SelfStartedBudget } from "../personal-agent/self-started-budget.ts";
import type {
  proactiveFoldReasons,
  proactiveHoldReasons,
} from "../personal-agent/storage-values.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import {
  briefScheduleIdOf,
  extraBriefScheduleIdsOf,
} from "../schedule/brief.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { endOfQuietHours } from "../time/quiet-hours.ts";
import { startOfLocalDay } from "../time/start-of-local-day.ts";
import { agentSchedulesDueWithinMergeWindow } from "./merge-window.ts";
import { openLoopsWithMutes } from "./muted-open-loops.ts";
import { ProactiveMessages } from "./proactive-messages.ts";

export const openLoopsInFold = 20;

export type ProactiveGateDecision =
  | { readonly _tag: "Send" }
  | {
      readonly _tag: "FoldIntoBrief";
      readonly openLoopIds: readonly string[];
      readonly reason: (typeof proactiveFoldReasons)[number];
      readonly budget?: number;
      readonly used?: number;
    }
  | {
      readonly _tag: "Hold";
      readonly until: DateTime.Utc;
      readonly reason: (typeof proactiveHoldReasons)[number];
    };

type GateBehavior = Pick<
  BehaviorConfig,
  | "defaultTimeZone"
  | "quietHours"
  | "proactiveMessageBudget"
  | "proactiveMergeWindowMillis"
  | "selfStartedDailyCostBudgetUsd"
  | "unknownCostUsdPerMillionInputTokens"
  | "unknownCostUsdPerMillionCachedInputTokens"
  | "unknownCostUsdPerMillionOutputTokens"
  | "unknownCostUsdForCallWithNoTokens"
>;

type GatedSchedule = Pick<Schedule, "openLoopIds" | "scheduleId">;

interface BudgetUse {
  readonly sends: number;
  readonly sentToday: number;
  readonly cost: SelfStartedBudget;
}

const budgetExceeded = ({ sends, sentToday, cost }: BudgetUse) => {
  if (sentToday >= sends) {
    return {
      reason: "message_budget",
      budget: sends,
      used: sentToday,
    } as const;
  }
  return cost.isReached
    ? ({
        reason: "cost_budget",
        budget: cost.budgetUsd,
        used: cost.spentUsd,
      } as const)
    : undefined;
};

const openLoopsToFold = Effect.fnUntraced(function* openLoopsToFold(
  schedule: GatedSchedule
) {
  const notes = yield* Notes;
  return schedule.openLoopIds.length > 0
    ? yield* notes.openLoopsAmong(schedule.openLoopIds)
    : (yield* notes.listOpenLoops({ offset: 0, limit: openLoopsInFold })).notes;
});

const foldIntoBriefDecision = Effect.fnUntraced(function* foldIntoBriefDecision(
  schedule: GatedSchedule,
  reason: (typeof proactiveFoldReasons)[number]
) {
  const openLoops = yield* openLoopsToFold(schedule);
  return {
    _tag: "FoldIntoBrief",
    openLoopIds: openLoops.map(({ noteId }) => noteId),
    reason,
  } satisfies ProactiveGateDecision;
});

const isBriefDueWithinMergeWindow = Effect.fnUntraced(
  function* isBriefDueWithinMergeWindow(
    behavior: Pick<GateBehavior, "proactiveMergeWindowMillis">,
    briefId: Option.Option<string>
  ) {
    if (Option.isNone(briefId)) {
      return false;
    }
    const due = yield* agentSchedulesDueWithinMergeWindow(behavior);
    return due.some(({ scheduleId }) => scheduleId === briefId.value);
  }
);

const sendsToday = Effect.fnUntraced(function* sendsToday(
  behavior: GateBehavior,
  timeZone: Option.Option<DateTime.TimeZone>
) {
  const preferences = yield* OwnerPreferences;
  const proactiveMessages = yield* ProactiveMessages;
  const { sends } = yield* preferences.proactiveMessageBudget(
    behavior.proactiveMessageBudget
  );
  const dayStart = startOfLocalDay(
    yield* DateTime.now,
    Option.getOrElse(timeZone, () => DateTime.zoneMakeOffset(0))
  );
  return { sends, sentToday: yield* proactiveMessages.sentSince(dayStart) };
});

const budgetFold = Effect.fnUntraced(function* budgetFold(
  behavior: GateBehavior,
  schedule: GatedSchedule,
  timeZone: Option.Option<DateTime.TimeZone>
) {
  const { sends, sentToday } = yield* sendsToday(behavior, timeZone);
  const exceeded = budgetExceeded({
    sends,
    sentToday,
    cost: yield* selfStartedBudgetToday(behavior),
  });
  if (exceeded === undefined) {
    return Option.none<ProactiveGateDecision>();
  }
  const fold = yield* foldIntoBriefDecision(schedule, exceeded.reason);
  return Option.some({ ...fold, ...exceeded });
});

export const quietHoursEnd = Effect.fnUntraced(function* quietHoursEnd(
  behavior: Pick<GateBehavior, "defaultTimeZone" | "quietHours">
) {
  const timeZone = yield* ownerTimeZone(behavior);
  if (Option.isNone(timeZone)) {
    return Option.none<DateTime.Utc>();
  }
  const preferences = yield* OwnerPreferences;
  const { quietHours } = yield* preferences.quietHours(behavior.quietHours);
  return endOfQuietHours(quietHours, yield* DateTime.now, timeZone.value);
});

const quietHoursHold = (
  behavior: Pick<GateBehavior, "defaultTimeZone" | "quietHours">
) =>
  quietHoursEnd(behavior).pipe(
    Effect.map(
      Option.map((until): ProactiveGateDecision => ({
        _tag: "Hold",
        until,
        reason: "quiet_hours",
      }))
    )
  );

const sendBudgetFold = Effect.fnUntraced(function* sendBudgetFold(
  behavior: GateBehavior,
  timeZone: Option.Option<DateTime.TimeZone>
) {
  const { sends, sentToday } = yield* sendsToday(behavior, timeZone);
  return sentToday >= sends
    ? Option.some<ProactiveGateDecision>({
        _tag: "FoldIntoBrief",
        openLoopIds: [],
        reason: "message_budget",
        budget: sends,
        used: sentToday,
      })
    : Option.none<ProactiveGateDecision>();
});

export const decideCheckIn = Effect.fnUntraced(function* decideCheckIn(
  behavior: GateBehavior
) {
  const timeZone = yield* ownerTimeZone(behavior);
  const hold = yield* quietHoursHold(behavior);
  if (Option.isSome(hold)) {
    return hold.value;
  }
  const fold = yield* sendBudgetFold(behavior, timeZone);
  return Option.getOrElse(fold, (): ProactiveGateDecision => ({
    _tag: "Send",
  }));
});

export const decideCoaching = Effect.fnUntraced(function* decideCoaching(
  behavior: GateBehavior
) {
  const timeZone = yield* ownerTimeZone(behavior);
  const hold = yield* quietHoursHold(behavior);
  if (Option.isSome(hold)) {
    return hold.value;
  }
  const { sends, sentToday } = yield* sendsToday(behavior, timeZone);
  const exceeded = budgetExceeded({
    sends,
    sentToday,
    cost: yield* selfStartedBudgetToday(behavior),
  });
  return exceeded === undefined
    ? ({ _tag: "Send" } satisfies ProactiveGateDecision)
    : ({
        _tag: "FoldIntoBrief",
        openLoopIds: [],
        ...exceeded,
      } satisfies ProactiveGateDecision);
});

export const decideProactiveMessage = Effect.fnUntraced(
  function* decideProactiveMessage(
    behavior: GateBehavior,
    schedule: GatedSchedule
  ) {
    const preferences = yield* OwnerPreferences;
    const notes = yield* Notes;
    const { open, muted } = yield* openLoopsWithMutes(
      { preferences, notes },
      schedule.openLoopIds
    );
    if (open.length > 0 && muted.length === open.length) {
      return {
        _tag: "FoldIntoBrief",
        openLoopIds: open.map(({ noteId }) => noteId),
        reason: "muted",
      } satisfies ProactiveGateDecision;
    }
    const extraBriefIds = yield* extraBriefScheduleIdsOf({
      journal: yield* Journal,
    });
    if (extraBriefIds.has(schedule.scheduleId)) {
      return { _tag: "Send" } satisfies ProactiveGateDecision;
    }
    const timeZone = yield* ownerTimeZone(behavior);
    const hold = yield* quietHoursHold(behavior);
    if (Option.isSome(hold)) {
      return hold.value;
    }
    const briefId = yield* briefScheduleIdOf({ journal: yield* Journal });
    if (Option.contains(briefId, schedule.scheduleId)) {
      return { _tag: "Send" } satisfies ProactiveGateDecision;
    }
    if (
      schedule.openLoopIds.length > 0 &&
      (yield* isBriefDueWithinMergeWindow(behavior, briefId))
    ) {
      return yield* foldIntoBriefDecision(schedule, "brief_soon");
    }
    const fold = yield* budgetFold(behavior, schedule, timeZone);
    return Option.isSome(fold)
      ? fold.value
      : ({ _tag: "Send" } satisfies ProactiveGateDecision);
  }
);
