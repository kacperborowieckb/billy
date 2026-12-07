import { DateTime, Effect, Option } from "effect";

import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { addDays, localPeriodOf } from "../routine/routine-period.ts";
import { routineLabelOf } from "../routine/routine-presentation.ts";
import { isPausedOn } from "../routine/routine-state.ts";
import { trackerOfRoutine } from "../routine/routine-tracker.ts";
import { Routines } from "../routine/routines.ts";
import type { StoredRoutine } from "../routine/routines.ts";
import { startOfLocalDay } from "../time/start-of-local-day.ts";
import {
  briefSuggestionsOf,
  effectiveLevelOf,
  getsSundayReview,
} from "./coaching-level.ts";
import { pickDaily, pickForBrief, pickForReview } from "./coaching-pick.ts";
import type { PickRequest } from "./coaching-pick.ts";
import { suggestionsOf } from "./coaching-scan.ts";
import type { RoutineSeries } from "./coaching-series.ts";
import type { CoachingSignal } from "./coaching-signal.ts";
import { CoachingSignals } from "./coaching-signals.ts";
import { isSunday, sundayReviewOf } from "./sunday-review.ts";
import type { SundayReview } from "./sunday-review.ts";

export const seriesDays = 84;

export interface CoachingPlan {
  readonly today: string;
  readonly suggestions: readonly CoachingSignal[];
  readonly review: SundayReview | undefined;
}

export const hasNothingToSend = ({ suggestions, review }: CoachingPlan) =>
  suggestions.length === 0 && review === undefined;

const localClockOf = (instant: string, timeZone: DateTime.TimeZone) => {
  const { hour, minute } = DateTime.toParts(
    DateTime.setZone(DateTime.makeUnsafe(instant), timeZone)
  );
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

interface SeriesRead {
  readonly from: string;
  readonly timeZone: DateTime.TimeZone;
}

export const readSeriesOf = Effect.fnUntraced(function* readSeriesOf(
  routines: Pick<Routines["Service"], "confirmedEntriesSince">,
  routine: StoredRoutine,
  { from, timeZone }: SeriesRead
) {
  const tracker = trackerOfRoutine(routine);
  const rows = Option.isNone(tracker)
    ? []
    : yield* routines.confirmedEntriesSince(tracker.value.trackerId, from);
  return {
    routineId: routine.routineId,
    version: routine.version,
    name: routineLabelOf(routine),
    checkInTime: routine.checkIn.time,
    target: routine.target,
    coachingLevel: routine.coachingLevel,
    fields: Option.match(tracker, {
      onNone: () => [],
      onSome: ({ fields }) => fields,
    }),
    entries: rows.map((row) => ({
      entryId: row.entryId,
      period: row.period,
      values: row.values,
      origin: row.origin,
      loggedAtLocalTime: localClockOf(row.createdAt, timeZone),
    })),
  } satisfies RoutineSeries;
});

const activeSeries = Effect.fnUntraced(function* activeSeries(
  today: string,
  timeZone: DateTime.TimeZone
) {
  const routines = yield* Routines;
  const active = (yield* routines.list).filter(
    (routine) => !isPausedOn(routine, today)
  );
  return yield* Effect.forEach(active, (routine) =>
    readSeriesOf(routines, routine, {
      from: addDays(today, -seriesDays),
      timeZone,
    })
  );
});

const pickRequestOf = Effect.fnUntraced(function* pickRequestOf(
  all: readonly RoutineSeries[],
  candidates: readonly CoachingSignal[],
  timeZone: DateTime.TimeZone
) {
  const preferences = yield* OwnerPreferences;
  const signals = yield* CoachingSignals;
  const now = yield* DateTime.now;
  return {
    candidates,
    memory: yield* signals.memoryOf(candidates.map(({ key }) => key)),
    mutedKinds: yield* preferences.mutedCoachingKinds,
    ownerLevel: yield* preferences.coachingLevel,
    routineLevels: new Map(
      all.map(({ routineId, coachingLevel }) => [routineId, coachingLevel])
    ),
    sentToday: yield* signals.sentSince(startOfLocalDay(now, timeZone)),
    now: DateTime.formatIso(now),
  } satisfies PickRequest;
});

const isTargetChangeOf = (
  signal: CoachingSignal,
  routineId: string | undefined
) =>
  signal.routineId === routineId &&
  (signal.kind === "target_lower" || signal.kind === "target_raise");

const reviewOf = (
  all: readonly RoutineSeries[],
  request: PickRequest,
  today: string
): CoachingPlan => {
  const coached = all.filter((series) =>
    getsSundayReview(effectiveLevelOf(request.ownerLevel, series.coachingLevel))
  );
  if (coached.length === 0) {
    return { today, suggestions: [], review: undefined };
  }
  const review = sundayReviewOf(coached, today);
  const focusId = review.focus?.series.routineId;
  const suggestion = pickForReview({
    ...request,
    candidates: request.candidates.filter(
      (signal) => !isTargetChangeOf(signal, focusId)
    ),
  });
  return {
    today,
    suggestions: suggestion === undefined ? [] : [suggestion],
    review,
  };
};

const scanned = Effect.fnUntraced(function* scanned(
  timeZone: DateTime.TimeZone
) {
  const signals = yield* CoachingSignals;
  yield* signals.settleOutcomes;
  const today = localPeriodOf(yield* DateTime.now, timeZone);
  const all = yield* activeSeries(today, timeZone);
  const candidates = suggestionsOf(all, today);
  yield* signals.record(candidates);
  return {
    today,
    all,
    request: yield* pickRequestOf(all, candidates, timeZone),
  };
});

const coachesInTheBrief = Effect.gen(function* coachesInTheBriefEffect() {
  const preferences = yield* OwnerPreferences;
  const routines = yield* Routines;
  const ownerLevel = yield* preferences.coachingLevel;
  const all = yield* routines.list;
  return [ownerLevel, ...all.map(({ coachingLevel }) => coachingLevel)].some(
    (level) => level !== undefined && briefSuggestionsOf(level) > 0
  );
});

export const briefCoachingFor = Effect.fnUntraced(function* briefCoachingFor(
  timeZone: DateTime.TimeZone
) {
  if (!(yield* coachesInTheBrief)) {
    return [];
  }
  const { request } = yield* scanned(timeZone);
  return pickForBrief(request);
});

export const coachingPlanFor = Effect.fnUntraced(function* coachingPlanFor(
  timeZone: DateTime.TimeZone
) {
  const { today, all, request } = yield* scanned(timeZone);
  return isSunday(today)
    ? reviewOf(all, request, today)
    : ({
        today,
        suggestions: pickDaily(request),
        review: undefined,
      } satisfies CoachingPlan);
});
