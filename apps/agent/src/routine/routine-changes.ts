import { eq } from "drizzle-orm";
import { DateTime, Effect, Option, Result } from "effect";

import type { CoachingLevel } from "../coaching/coaching-level.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { Schedules } from "../schedule/schedules.ts";
import { moveCheckIn } from "./check-in-move.ts";
import type { PinnedMetric } from "./pinned-metric.ts";
import { changedPinnedMetricsOf } from "./pinned-metrics.ts";
import {
  changedCheckInOf,
  changedFieldsOf,
  changedValue,
  changesTrackerFields,
  targetProblemsOf,
} from "./routine-change.ts";
import type { RoutineChange, TargetChange } from "./routine-change.ts";
import { encodeManifest } from "./routine-manifest.ts";
import type { CheckInSettings, WeeklyTarget } from "./routine-manifest.ts";
import { localPeriodOf, loggedPeriodOf } from "./routine-period.ts";
import {
  routines,
  routineVersions,
  trackers,
  trackerVersions,
} from "./routine-schema.ts";
import type { RoutineStateOn } from "./routine-state.ts";
import { trackerOfRoutine } from "./routine-tracker.ts";
import type { StoredRoutine, StoredTracker } from "./routines.ts";
import { encodeFields } from "./tracker-fields.ts";
import type { TrackerField } from "./tracker-fields.ts";

export type CurrentRoutine =
  | { readonly _tag: "RoutineGone" }
  | { readonly _tag: "StaleVersion"; readonly currentVersion: number }
  | { readonly _tag: "Current"; readonly routine: StoredRoutine };

export interface RoutineChangeRequest {
  readonly routineId: string;
  readonly expectedVersion: number;
  readonly change: RoutineChange;
  readonly timeZone: DateTime.TimeZone.Named;
  readonly trustLevel: TrustLevel;
  readonly replacesEveryWrittenLabel?: boolean;
  readonly sourceEventId: string;
}

export type RoutineChanged =
  | Exclude<CurrentRoutine, { readonly _tag: "Current" }>
  | { readonly _tag: "Refused"; readonly problems: readonly string[] }
  | {
      readonly _tag: "Changed";
      readonly before: StoredRoutine;
      readonly routine: StoredRoutine;
    };

export type RoutineStateChange =
  | { readonly state: "active" }
  | { readonly state: "paused" }
  | { readonly state: "held"; readonly until: string };

export interface RoutineStateRequest {
  readonly routineId: string;
  readonly expectedVersion: number;
  readonly next: RoutineStateChange;
  readonly trustLevel: TrustLevel;
  readonly sourceEventId: string;
}

export type RoutineStateSet =
  | Exclude<CurrentRoutine, { readonly _tag: "Current" }>
  | { readonly _tag: "StateSet"; readonly routine: StoredRoutine };

interface RoutineChangeStores {
  readonly database: AgentStorage["Service"]["database"];
  readonly schedules: Schedules["Service"];
  readonly byId: (
    routineId: string
  ) => Effect.Effect<Option.Option<StoredRoutine>, unknown>;
}

interface TrackerFieldsWrite {
  readonly routine: StoredRoutine;
  readonly tracker: StoredTracker;
  readonly fields: readonly TrackerField[];
  readonly dayMeaning: string | undefined;
  readonly nowText: string;
}

interface NextVersion {
  readonly routine: StoredRoutine;
  readonly checkIn: CheckInSettings;
  readonly stateOn: RoutineStateOn;
  readonly target: WeeklyTarget | undefined;
  readonly coachingLevel: CoachingLevel | undefined;
  readonly pinnedMetrics: readonly PinnedMetric[] | undefined;
  readonly trustLevel: TrustLevel;
  readonly replacesEveryWrittenLabel?: boolean;
  readonly sourceEventId: string;
  readonly nowText: string;
}

const trustAfterChange = (
  routine: StoredRoutine,
  trustLevel: TrustLevel,
  replacesEveryWrittenLabel: boolean
): TrustLevel => {
  if (replacesEveryWrittenLabel) {
    return trustLevel;
  }
  return routine.trustLevel === "untrusted" || trustLevel === "untrusted"
    ? "untrusted"
    : "owner";
};

const isSameTarget = (current: WeeklyTarget, next: TargetChange) =>
  current.perWeek === next.perWeek && current.field === next.field;

export const weeklyTargetAfter = (
  current: WeeklyTarget | undefined,
  change: TargetChange | null | undefined,
  today: string
): WeeklyTarget | undefined => {
  if (change === undefined) {
    return current;
  }
  if (change === null) {
    return undefined;
  }
  return current !== undefined && isSameTarget(current, change)
    ? current
    : { ...change, effectiveFrom: today };
};

const trackerOf = (routine: StoredRoutine) =>
  Option.match(trackerOfRoutine(routine), {
    onNone: () => Effect.die("A Routine has no Tracker"),
    onSome: Effect.succeed,
  });

export const makeRoutineChanges = ({
  database,
  schedules,
  byId,
}: RoutineChangeStores) => {
  const currentFor = Effect.fnUntraced(function* currentFor(
    routineId: string,
    expectedVersion: number
  ) {
    const routine = yield* byId(routineId);
    if (Option.isNone(routine)) {
      return { _tag: "RoutineGone" } satisfies CurrentRoutine;
    }
    return routine.value.version === expectedVersion
      ? ({ _tag: "Current", routine: routine.value } satisfies CurrentRoutine)
      : ({
          _tag: "StaleVersion",
          currentVersion: routine.value.version,
        } satisfies CurrentRoutine);
  });

  const writeTrackerFields = Effect.fnUntraced(function* writeTrackerFields({
    routine,
    tracker,
    fields,
    dayMeaning,
    nowText,
  }: TrackerFieldsWrite) {
    yield* database.insert(trackerVersions).values({
      trackerId: tracker.trackerId,
      routineId: routine.routineId,
      version: tracker.version + 1,
      fields: encodeFields(fields),
      dayMeaning: dayMeaning ?? null,
      createdAt: nowText,
    });
    yield* database
      .update(trackers)
      .set({ currentVersion: tracker.version + 1 })
      .where(eq(trackers.trackerId, tracker.trackerId));
  });

  const writeNextVersion = Effect.fnUntraced(function* writeNextVersion({
    routine,
    checkIn,
    stateOn,
    target,
    coachingLevel,
    pinnedMetrics,
    trustLevel,
    replacesEveryWrittenLabel,
    sourceEventId,
    nowText,
  }: NextVersion) {
    const version = routine.version + 1;
    yield* database.insert(routineVersions).values({
      routineId: routine.routineId,
      version,
      manifest: encodeManifest({
        trackerIds: routine.trackers.map(({ trackerId }) => trackerId),
        checkIn,
        stateOn,
        target,
        coachingLevel,
        pinnedMetrics,
      }),
      sourceEventId,
      createdAt: nowText,
    });
    yield* database
      .update(routines)
      .set({
        currentVersion: version,
        trustLevel: trustAfterChange(
          routine,
          trustLevel,
          replacesEveryWrittenLabel === true
        ),
        changedAt: nowText,
      })
      .where(eq(routines.routineId, routine.routineId));
  });

  const changeOnce = Effect.fnUntraced(function* changeOnce(
    request: RoutineChangeRequest
  ) {
    const current = yield* currentFor(
      request.routineId,
      request.expectedVersion
    );
    if (current._tag !== "Current") {
      return current;
    }
    const before = current.routine;
    const tracker = yield* trackerOf(before);
    const fields = changedFieldsOf(tracker.fields, request.change);
    if (Result.isFailure(fields)) {
      return {
        _tag: "Refused",
        problems: fields.failure,
      } satisfies RoutineChanged;
    }
    const targetProblems = targetProblemsOf(
      fields.success,
      request.change.target
    );
    if (targetProblems.length > 0) {
      return {
        _tag: "Refused",
        problems: targetProblems,
      } satisfies RoutineChanged;
    }
    const pinnedMetrics = changedPinnedMetricsOf(
      before.pinnedMetrics,
      fields.success,
      request.change
    );
    if (Result.isFailure(pinnedMetrics)) {
      return {
        _tag: "Refused",
        problems: pinnedMetrics.failure,
      } satisfies RoutineChanged;
    }
    const now = yield* DateTime.now;
    const nowText = DateTime.formatIso(now);
    const name = request.change.name ?? before.name;
    const checkIn = changedCheckInOf(
      before.checkIn,
      request.change,
      localPeriodOf(now, request.timeZone)
    );
    if (changesTrackerFields(request.change)) {
      yield* writeTrackerFields({
        routine: before,
        tracker,
        fields: fields.success,
        dayMeaning:
          request.change.dayMeaning === undefined
            ? tracker.dayMeaning
            : (request.change.dayMeaning ?? undefined),
        nowText,
      });
    }
    if (checkIn.time !== before.checkIn.time) {
      yield* moveCheckIn(schedules, {
        scheduleId: before.checkIn.scheduleId,
        time: checkIn.time,
        timeZone: request.timeZone,
        eventId: request.sourceEventId,
      });
    }
    yield* database
      .update(trackers)
      .set({ name })
      .where(eq(trackers.trackerId, tracker.trackerId));
    yield* writeNextVersion({
      routine: before,
      checkIn,
      stateOn: before,
      target: weeklyTargetAfter(
        before.target,
        request.change.target,
        loggedPeriodOf(now, request.timeZone)
      ),
      coachingLevel: changedValue(
        before.coachingLevel,
        request.change.coachingLevel
      ),
      pinnedMetrics: pinnedMetrics.success,
      trustLevel: request.trustLevel,
      replacesEveryWrittenLabel: request.replacesEveryWrittenLabel === true,
      sourceEventId: request.sourceEventId,
      nowText,
    });
    yield* database
      .update(routines)
      .set({ name })
      .where(eq(routines.routineId, before.routineId));
    const routine = Option.getOrThrow(yield* byId(before.routineId));
    return { _tag: "Changed", before, routine } satisfies RoutineChanged;
  });

  const change = (request: RoutineChangeRequest) =>
    database.transaction(() => changeOnce(request));

  const setStateOnce = Effect.fnUntraced(function* setStateOnce({
    routineId,
    expectedVersion,
    next,
    trustLevel,
    sourceEventId,
  }: RoutineStateRequest) {
    const current = yield* currentFor(routineId, expectedVersion);
    if (current._tag !== "Current") {
      return current;
    }
    yield* writeNextVersion({
      routine: current.routine,
      checkIn: current.routine.checkIn,
      stateOn: {
        state: next.state,
        heldUntil: next.state === "held" ? next.until : undefined,
      },
      target: current.routine.target,
      coachingLevel: current.routine.coachingLevel,
      pinnedMetrics: current.routine.pinnedMetrics,
      trustLevel,
      sourceEventId,
      nowText: DateTime.formatIso(yield* DateTime.now),
    });
    yield* database
      .update(routines)
      .set({
        state: next.state,
        heldUntil: next.state === "held" ? next.until : null,
      })
      .where(eq(routines.routineId, routineId));
    return {
      _tag: "StateSet",
      routine: Option.getOrThrow(yield* byId(routineId)),
    } satisfies RoutineStateSet;
  });

  const setState = (request: RoutineStateRequest) =>
    database.transaction(() => setStateOnce(request));

  return { currentFor, change, setState };
};
