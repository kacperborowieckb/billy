import { and, eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { Schedules } from "../schedule/schedules.ts";
import { namedTimeZone } from "../time/time-zone.ts";
import { moveCheckIn } from "./check-in-move.ts";
import { decodeManifest } from "./routine-manifest.ts";
import {
  routines,
  routineVersions,
  trackers,
  trackerVersions,
} from "./routine-schema.ts";
import { trackerOfRoutine } from "./routine-tracker.ts";
import type { StoredRoutine } from "./routines.ts";

export interface RoutineBeforeChange {
  readonly version: number;
  readonly name: string;
  readonly trackerVersion: number;
}

export interface RoutineRestoreTarget {
  readonly routineId: string;
  readonly version: number;
  readonly earlier: RoutineBeforeChange;
  readonly timeZone: string;
}

export interface RoutineRestoreRequest extends RoutineRestoreTarget {
  readonly eventId: string;
}

interface RoutineRestoreStores {
  readonly database: AgentStorage["Service"]["database"];
  readonly schedules: Schedules["Service"];
  readonly byId: (
    routineId: string
  ) => Effect.Effect<Option.Option<StoredRoutine>, unknown>;
}

export const routineBeforeChangeOf = (
  routine: StoredRoutine
): RoutineBeforeChange => ({
  version: routine.version,
  name: routine.name,
  trackerVersion: Option.match(trackerOfRoutine(routine), {
    onNone: () => 0,
    onSome: ({ version }) => version,
  }),
});

export const makeRoutineRestore = ({
  database,
  schedules,
  byId,
}: RoutineRestoreStores) => {
  const currentAt = Effect.fnUntraced(function* currentAt({
    routineId,
    version,
  }: Pick<RoutineRestoreTarget, "routineId" | "version">) {
    return Option.filter(
      yield* byId(routineId),
      (routine) => routine.version === version
    );
  });

  const isUnchangedSinceChange = (
    target: Pick<RoutineRestoreTarget, "routineId" | "version">
  ) => currentAt(target).pipe(Effect.map(Option.isSome));

  const earlierManifestOf = Effect.fnUntraced(function* earlierManifestOf(
    routineId: string,
    version: number
  ) {
    const [row] = yield* database
      .select({ manifest: routineVersions.manifest })
      .from(routineVersions)
      .where(
        and(
          eq(routineVersions.routineId, routineId),
          eq(routineVersions.version, version)
        )
      );
    return Option.fromNullishOr(row?.manifest);
  });

  const restoreTrackerFields = Effect.fnUntraced(function* restoreTrackerFields(
    routine: StoredRoutine,
    earlierTrackerVersion: number,
    nowText: string
  ) {
    const tracker = trackerOfRoutine(routine);
    if (
      Option.isNone(tracker) ||
      tracker.value.version === earlierTrackerVersion
    ) {
      return;
    }
    const { trackerId, version } = tracker.value;
    const [earlier] = yield* database
      .select({
        fields: trackerVersions.fields,
        dayMeaning: trackerVersions.dayMeaning,
      })
      .from(trackerVersions)
      .where(
        and(
          eq(trackerVersions.trackerId, trackerId),
          eq(trackerVersions.version, earlierTrackerVersion)
        )
      );
    if (earlier === undefined) {
      return;
    }
    yield* database.insert(trackerVersions).values({
      trackerId,
      routineId: routine.routineId,
      version: version + 1,
      fields: earlier.fields,
      dayMeaning: earlier.dayMeaning,
      createdAt: nowText,
    });
    yield* database
      .update(trackers)
      .set({ currentVersion: version + 1 })
      .where(eq(trackers.trackerId, trackerId));
  });

  const currentZoneOf = Effect.fnUntraced(function* currentZoneOf(
    routine: StoredRoutine,
    recordedZone: string
  ) {
    const schedule = yield* schedules.byId(routine.checkIn.scheduleId);
    const scheduleZone = Option.flatMapNullishOr(
      schedule,
      ({ repeat }) => repeat?.timeZone
    );
    return Option.isSome(scheduleZone)
      ? scheduleZone
      : namedTimeZone(recordedZone);
  });

  const moveCheckInBack = Effect.fnUntraced(function* moveCheckInBack(
    routine: StoredRoutine,
    time: string,
    { timeZone, eventId }: RoutineRestoreRequest
  ) {
    if (time === routine.checkIn.time) {
      return;
    }
    const zone = yield* currentZoneOf(routine, timeZone);
    if (Option.isNone(zone)) {
      return;
    }
    yield* moveCheckIn(schedules, {
      scheduleId: routine.checkIn.scheduleId,
      time,
      timeZone: zone.value,
      eventId,
    });
  });

  const restoreOnce = Effect.fnUntraced(function* restoreOnce(
    request: RoutineRestoreRequest
  ) {
    const current = yield* currentAt(request);
    const manifestText = yield* earlierManifestOf(
      request.routineId,
      request.earlier.version
    );
    if (Option.isNone(current) || Option.isNone(manifestText)) {
      return false;
    }
    const routine = current.value;
    const manifest = decodeManifest(manifestText.value);
    const nowText = DateTime.formatIso(yield* DateTime.now);
    yield* restoreTrackerFields(
      routine,
      request.earlier.trackerVersion,
      nowText
    );
    yield* moveCheckInBack(routine, manifest.checkIn.time, request);
    yield* database.insert(routineVersions).values({
      routineId: routine.routineId,
      version: routine.version + 1,
      manifest: manifestText.value,
      sourceEventId: request.eventId,
      createdAt: nowText,
    });
    yield* database
      .update(routines)
      .set({
        name: request.earlier.name,
        currentVersion: routine.version + 1,
        state: manifest.stateOn.state,
        heldUntil: manifest.stateOn.heldUntil ?? null,
        changedAt: nowText,
      })
      .where(eq(routines.routineId, routine.routineId));
    yield* database
      .update(trackers)
      .set({ name: request.earlier.name })
      .where(eq(trackers.routineId, routine.routineId));
    return true;
  });

  const restoreIfUnchanged = (request: RoutineRestoreRequest) =>
    database.transaction(() => restoreOnce(request));

  return { isUnchangedSinceChange, restoreIfUnchanged };
};
