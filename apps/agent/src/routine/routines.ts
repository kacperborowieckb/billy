import { and, asc, eq, inArray } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { Schedules } from "../schedule/schedules.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import { makeCheckInAnswers } from "./check-in-answers.ts";
import {
  decodeDoneValues,
  RoutineManifestJsonSchema,
  TrackerFieldsJsonSchema,
  yesOrNoHabitFields,
} from "./routine-manifest.ts";
import type { RoutineManifest, TrackerField } from "./routine-manifest.ts";
import { metricOf, periodsSoFarInWeek, weekQueryOf } from "./routine-query.ts";
import type { MetricQuery } from "./routine-query.ts";
import {
  checkInAnswers,
  routines,
  routineVersions,
  trackerEntries,
  trackers,
  trackerVersions,
} from "./routine-schema.ts";

const encodeManifest = Schema.encodeSync(RoutineManifestJsonSchema);
const decodeManifest = Schema.decodeUnknownSync(RoutineManifestJsonSchema);
const encodeFields = Schema.encodeSync(TrackerFieldsJsonSchema);
const decodeFields = Schema.decodeUnknownSync(TrackerFieldsJsonSchema);

export interface RoutineSetUpRequest {
  readonly name: string;
  readonly checkInTime: string;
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
  readonly trustLevel: TrustLevel;
  readonly changedAt: string;
  readonly checkIn: RoutineManifest["checkIn"];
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
      trustLevel: row.trustLevel,
      changedAt: row.changedAt,
      checkIn: manifest.checkIn,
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

  const listActive = Effect.gen(function* listActiveEffect() {
    const rows = yield* database
      .select()
      .from(routines)
      .where(eq(routines.state, "active"))
      .orderBy(asc(routines.createdAt), asc(routines.routineId));
    return yield* Effect.forEach(rows, storedOf);
  });

  const setUpOnce = Effect.fnUntraced(function* setUpOnce({
    name,
    checkInTime,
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
    const rule = { _tag: "Daily" as const, time: checkInTime };
    const { schedule } = yield* schedules.set({
      action: { _tag: "CheckIn", routineId },
      setBy: "owner",
      dueAt: nextOccurrence(rule, now, timeZone),
      repeat: { rule, timeZone },
      sourceEventId,
    });
    const manifest: RoutineManifest = {
      trackerIds: [trackerId],
      checkIn: { scheduleId: schedule.scheduleId, time: checkInTime },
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
      fields: encodeFields(yesOrNoHabitFields),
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

  return {
    byId,
    listActive,
    setUp,
    isUnchangedSinceSetUp,
    deleteIfUnchanged,
    runMetric,
    weekProgress,
    ...answers,
  };
});

export class Routines extends Context.Service<
  Routines,
  Effect.Success<typeof makeRoutines>
>()("Routines") {
  static readonly layer = Layer.effect(Routines, makeRoutines);
}
