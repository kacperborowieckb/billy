import { and, asc, eq, inArray, or } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { ensureCoachSchedule } from "../coaching/coach-schedule.ts";
import type { CoachingLevel } from "../coaching/coaching-level.ts";
import { coachingSignals } from "../coaching/coaching-schema.ts";
import type { TrustLevel } from "../notes/note.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { Schedules } from "../schedule/schedules.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import { makeCheckInAnswers } from "./check-in-answers.ts";
import { makeEntryRestores } from "./entry-restores.ts";
import { makeRoutineChanges } from "./routine-changes.ts";
import { makeRoutineDays } from "./routine-days.ts";
import {
  decodeDoneValues,
  decodeManifest,
  encodeManifest,
} from "./routine-manifest.ts";
import type {
  CheckInSettings,
  NewCheckIn,
  RoutineManifest,
  WeeklyTarget,
} from "./routine-manifest.ts";
import { makeRoutineMetrics } from "./routine-metrics.ts";
import { metricOf, periodsSoFarInWeek, weekQueryOf } from "./routine-query.ts";
import type { MetricQuery } from "./routine-query.ts";
import { makeRoutineRestore } from "./routine-restore.ts";
import {
  checkInAnswers,
  entryRevisions,
  queryMisses,
  routines,
  routineVersions,
  trackerEntries,
  trackers,
  trackerVersions,
} from "./routine-schema.ts";
import type { RoutineState } from "./routine-values.ts";
import { makeSeriesEntries } from "./series-entries.ts";
import { makeTrackerEntries } from "./tracker-entries.ts";
import {
  decodeFields,
  encodeFields,
  yesOrNoHabitFields,
} from "./tracker-fields.ts";
import type { TrackerField } from "./tracker-fields.ts";

export interface RoutineSetUpRequest {
  readonly name: string;
  readonly checkIn: NewCheckIn;
  readonly fields?: readonly TrackerField[] | undefined;
  readonly timeZone: DateTime.TimeZone.Named;
  readonly trustLevel: TrustLevel;
  readonly sourceEventId: string;
}

export interface StoredTracker {
  readonly trackerId: string;
  readonly name: string;
  readonly version: number;
  readonly fields: readonly TrackerField[];
}

export interface StoredRoutine {
  readonly routineId: string;
  readonly name: string;
  readonly version: number;
  readonly state: RoutineState;
  readonly heldUntil: string | undefined;
  readonly trustLevel: TrustLevel;
  readonly changedAt: string;
  readonly checkIn: CheckInSettings;
  readonly target: WeeklyTarget | undefined;
  readonly coachingLevel: CoachingLevel | undefined;
  readonly trackers: readonly StoredTracker[];
}

export interface RoutineSetUp {
  readonly routine: StoredRoutine;
  readonly alreadySet: boolean;
}

export interface WeekProgress {
  readonly streak: number;
  readonly doneThisWeek: number;
  readonly daysThisWeek: number;
}

export interface RoutineDeleteRequest {
  readonly routineId: string;
  readonly changedAt: string;
  readonly eventId: string;
}

const makeRoutines = Effect.gen(function* makeRoutinesEffect() {
  const { database } = yield* AgentStorage;
  const schedules = yield* Schedules;

  const trackersOf = Effect.fnUntraced(function* trackersOf(
    manifest: RoutineManifest
  ) {
    const rows = yield* database
      .select({
        trackerId: trackers.trackerId,
        name: trackers.name,
        version: trackers.currentVersion,
        fields: trackerVersions.fields,
      })
      .from(trackers)
      .innerJoin(
        trackerVersions,
        and(
          eq(trackerVersions.trackerId, trackers.trackerId),
          eq(trackerVersions.version, trackers.currentVersion)
        )
      )
      .where(inArray(trackers.trackerId, [...manifest.trackerIds]));
    return rows.map((row): StoredTracker => ({
      ...row,
      fields: decodeFields(row.fields),
    }));
  });

  const storedOf = Effect.fnUntraced(function* storedOf(
    row: typeof routines.$inferSelect
  ) {
    const [version] = yield* database
      .select({ manifest: routineVersions.manifest })
      .from(routineVersions)
      .where(
        and(
          eq(routineVersions.routineId, row.routineId),
          eq(routineVersions.version, row.currentVersion)
        )
      );
    if (version === undefined) {
      return yield* Effect.die("A Routine has no stored current version");
    }
    const manifest = decodeManifest(version.manifest);
    return {
      routineId: row.routineId,
      name: row.name,
      version: row.currentVersion,
      state: row.state,
      heldUntil: row.heldUntil ?? undefined,
      trustLevel: row.trustLevel,
      changedAt: row.changedAt,
      checkIn: manifest.checkIn,
      target: manifest.target,
      coachingLevel: manifest.coachingLevel,
      trackers: yield* trackersOf(manifest),
    } satisfies StoredRoutine;
  });

  const byId = Effect.fnUntraced(function* byId(routineId: string) {
    const [row] = yield* database
      .select()
      .from(routines)
      .where(eq(routines.routineId, routineId));
    return row === undefined
      ? Option.none<StoredRoutine>()
      : Option.some(yield* storedOf(row));
  });

  const list = Effect.gen(function* listEffect() {
    const rows = yield* database
      .select()
      .from(routines)
      .orderBy(asc(routines.createdAt), asc(routines.routineId));
    return yield* Effect.forEach(rows, storedOf);
  });

  const setUpOnce = Effect.fnUntraced(function* setUpOnce({
    name,
    checkIn,
    fields = yesOrNoHabitFields,
    timeZone,
    trustLevel,
    sourceEventId,
  }: RoutineSetUpRequest) {
    const [existing] = yield* database
      .select()
      .from(routines)
      .where(
        and(eq(routines.sourceEventId, sourceEventId), eq(routines.name, name))
      );
    if (existing !== undefined) {
      return {
        routine: yield* storedOf(existing),
        alreadySet: true,
      } satisfies RoutineSetUp;
    }
    const routineId = crypto.randomUUID();
    const trackerId = crypto.randomUUID();
    const now = yield* DateTime.now;
    const nowText = DateTime.formatIso(now);
    const rule = { _tag: "Daily" as const, time: checkIn.time };
    const { schedule } = yield* schedules.set({
      action: { _tag: "CheckIn", routineId },
      setBy: "owner",
      dueAt: nextOccurrence(rule, now, timeZone),
      repeat: { rule, timeZone },
      sourceEventId,
    });
    yield* ensureCoachSchedule(schedules, { timeZone, sourceEventId });
    const manifest: RoutineManifest = {
      trackerIds: [trackerId],
      checkIn: { ...checkIn, scheduleId: schedule.scheduleId },
      stateOn: { state: "active", heldUntil: undefined },
    };
    yield* database.insert(routines).values({
      routineId,
      name,
      state: "active",
      currentVersion: 1,
      origin: "owner_asked",
      trustLevel,
      sourceEventId,
      createdAt: nowText,
      changedAt: nowText,
    });
    yield* database.insert(routineVersions).values({
      routineId,
      version: 1,
      manifest: encodeManifest(manifest),
      sourceEventId,
      createdAt: nowText,
    });
    yield* database.insert(trackers).values({
      trackerId,
      routineId,
      name,
      currentVersion: 1,
      createdAt: nowText,
    });
    yield* database.insert(trackerVersions).values({
      trackerId,
      routineId,
      version: 1,
      fields: encodeFields(fields),
      createdAt: nowText,
    });
    const stored = yield* byId(routineId);
    return {
      routine: Option.getOrThrow(stored),
      alreadySet: false,
    } satisfies RoutineSetUp;
  });

  const setUp = (request: RoutineSetUpRequest) =>
    database.transaction(() => setUpOnce(request));

  const hasEntries = Effect.fnUntraced(function* hasEntries(routineId: string) {
    const [entry] = yield* database
      .select({ entryId: trackerEntries.entryId })
      .from(trackerEntries)
      .where(eq(trackerEntries.routineId, routineId))
      .limit(1);
    return entry !== undefined;
  });

  const isSetUpUnchanged = Effect.fnUntraced(function* isSetUpUnchanged(
    routine: Option.Option<StoredRoutine>,
    changedAt: string
  ) {
    return (
      Option.isSome(routine) &&
      routine.value.version === 1 &&
      routine.value.changedAt === changedAt &&
      !(yield* hasEntries(routine.value.routineId))
    );
  });

  const isUnchangedSinceSetUp = Effect.fnUntraced(
    function* isUnchangedSinceSetUp({
      routineId,
      changedAt,
    }: Pick<RoutineDeleteRequest, "routineId" | "changedAt">) {
      return yield* isSetUpUnchanged(yield* byId(routineId), changedAt);
    }
  );

  const deleteRows = Effect.fnUntraced(function* deleteRows(routineId: string) {
    yield* database
      .delete(coachingSignals)
      .where(
        or(
          eq(coachingSignals.routineId, routineId),
          eq(coachingSignals.otherRoutineId, routineId)
        )
      );
    yield* database
      .update(queryMisses)
      .set({ trackerId: null })
      .where(
        inArray(
          queryMisses.trackerId,
          database
            .select({ trackerId: trackers.trackerId })
            .from(trackers)
            .where(eq(trackers.routineId, routineId))
        )
      );
    yield* database
      .delete(entryRevisions)
      .where(eq(entryRevisions.routineId, routineId));
    yield* database
      .delete(checkInAnswers)
      .where(eq(checkInAnswers.routineId, routineId));
    yield* database
      .delete(trackerEntries)
      .where(eq(trackerEntries.routineId, routineId));
    yield* database
      .delete(trackerVersions)
      .where(eq(trackerVersions.routineId, routineId));
    yield* database.delete(trackers).where(eq(trackers.routineId, routineId));
    yield* database
      .delete(routineVersions)
      .where(eq(routineVersions.routineId, routineId));
    yield* database.delete(routines).where(eq(routines.routineId, routineId));
  });

  const deleteUnchanged = Effect.fnUntraced(function* deleteUnchanged(
    request: RoutineDeleteRequest
  ) {
    const routine = yield* byId(request.routineId);
    if (
      Option.isNone(routine) ||
      !(yield* isSetUpUnchanged(routine, request.changedAt))
    ) {
      return Option.none<StoredRoutine>();
    }
    yield* schedules.cancel({
      scheduleId: routine.value.checkIn.scheduleId,
      eventId: request.eventId,
    });
    yield* deleteRows(request.routineId);
    return routine;
  });

  const deleteIfUnchanged = (request: RoutineDeleteRequest) =>
    database.transaction(() => deleteUnchanged(request));

  const donePeriodsOf = Effect.fnUntraced(function* donePeriodsOf(
    trackerId: string
  ) {
    const rows = yield* database
      .select({ period: trackerEntries.period, values: trackerEntries.values })
      .from(trackerEntries)
      .where(
        and(
          eq(trackerEntries.trackerId, trackerId),
          eq(trackerEntries.recordState, "confirmed")
        )
      );
    return new Set(
      rows.flatMap(({ period, values }) =>
        Option.exists(decodeDoneValues(values), ({ done }) => done)
          ? [period]
          : []
      )
    );
  });

  const runMetric = Effect.fnUntraced(function* runMetric(query: MetricQuery) {
    return metricOf(query, yield* donePeriodsOf(query.trackerId));
  });

  const weekProgress = Effect.fnUntraced(function* weekProgress(
    trackerId: string,
    period: string
  ) {
    return {
      streak: yield* runMetric({ _tag: "Streak", trackerId, endingAt: period }),
      doneThisWeek: yield* runMetric(weekQueryOf(trackerId, period)),
      daysThisWeek: periodsSoFarInWeek(period),
    } satisfies WeekProgress;
  });

  const answers = makeCheckInAnswers(database, byId);
  const metrics = makeRoutineMetrics(database, byId);
  const entries = makeTrackerEntries(database, byId);
  const days = makeRoutineDays(database, byId);
  const { change, setState } = makeRoutineChanges({
    database,
    schedules,
    byId,
  });
  const restore = makeRoutineRestore({ database, schedules, byId });

  return {
    byId,
    list,
    setUp,
    change,
    setState,
    isUnchangedSinceSetUp,
    deleteIfUnchanged,
    ...restore,
    runMetric,
    weekProgress,
    ...makeSeriesEntries(database),
    ...answers,
    ...entries,
    ...makeEntryRestores(database),
    ...metrics,
    ...days,
  };
});

export class Routines extends Context.Service<
  Routines,
  Effect.Success<typeof makeRoutines>
>()("Routines") {
  static readonly layer = Layer.effect(Routines, makeRoutines);
}
