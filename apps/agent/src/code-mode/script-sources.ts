import { Effect, Option, Schema } from "effect";
import type { DateTime } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import { dayMeaningOf } from "../routine/day-meaning.ts";
import { addDays } from "../routine/routine-period.ts";
import type { Routines, StoredRoutine } from "../routine/routines.ts";
import { valuesInFieldUnitsOf } from "../routine/tracker-fields.ts";
import { sha256Hex } from "../sha256-hex.ts";
import type {
  SnapshotDayState,
  SnapshotEntry,
  SnapshotTracker,
  TrackerSnapshotRows,
} from "./tracker-snapshot.ts";

export const ScriptSourcesSchema = Schema.Struct({
  trackerIds: Schema.NonEmptyArray(Schema.String),
  drafts: Schema.optionalKey(Schema.Boolean),
});

export type ScriptSources = typeof ScriptSourcesSchema.Type;

export interface SourceDays {
  readonly today: string;
  readonly timeZone: DateTime.TimeZone;
}

export interface FrozenSources {
  readonly rows: TrackerSnapshotRows;
  readonly rowIds: {
    readonly trackers: readonly string[];
    readonly entries: readonly string[];
  };
  readonly rowCount: number;
  readonly trustLevel: TrustLevel;
  readonly snapshotHash: string;
}

export type SourcesRead =
  | { readonly _tag: "Frozen"; readonly frozen: FrozenSources }
  | {
      readonly _tag: "UnknownTrackers";
      readonly trackerIds: readonly string[];
    }
  | {
      readonly _tag: "TooManyRows";
      readonly rows: number;
      readonly limit: number;
    };

interface DeclaredTracker {
  readonly routine: StoredRoutine;
  readonly tracker: StoredRoutine["trackers"][number];
}

const declaredTrackersOf = (
  current: readonly StoredRoutine[],
  trackerIds: readonly string[]
) => {
  const known = new Map<string, DeclaredTracker>(
    current.flatMap((routine) =>
      routine.trackers.map(
        (tracker) => [tracker.trackerId, { routine, tracker }] as const
      )
    )
  );
  const unique = [...new Set(trackerIds)].toSorted();
  return {
    declared: unique.flatMap((trackerId) => {
      const found = known.get(trackerId);
      return found === undefined ? [] : [found];
    }),
    unknown: unique.filter((trackerId) => !known.has(trackerId)),
  };
};

const snapshotTrackerOf = ({
  routine,
  tracker,
}: DeclaredTracker): SnapshotTracker => ({
  id: tracker.trackerId,
  name: tracker.name,
  version: tracker.version,
  fields: tracker.fields,
  startedOn: tracker.startedOn ?? null,
  dayMeaning: dayMeaningOf(tracker),
  trustLevel: routine.trustLevel,
});

const dayStatesOf = Effect.fnUntraced(function* dayStatesOf(
  routines: Routines["Service"],
  { routine, tracker }: DeclaredTracker,
  { today, timeZone }: SourceDays
) {
  const yesterday = addDays(today, -1);
  if (tracker.startedOn === undefined || tracker.startedOn > yesterday) {
    return [];
  }
  const days = yield* routines.dayStatesOf({
    routineId: routine.routineId,
    from: tracker.startedOn,
    to: yesterday,
    today,
    timeZone,
  });
  return Option.getOrElse(days, () => []).map(
    ({ period, state }): SnapshotDayState => ({
      trackerId: tracker.trackerId,
      day: period,
      state,
    })
  );
});

const runTrustOf = (
  trackers: readonly SnapshotTracker[],
  entries: readonly SnapshotEntry[]
): TrustLevel =>
  [...trackers, ...entries].some(({ trustLevel }) => trustLevel !== "owner")
    ? "untrusted"
    : "owner";

export interface FreezeRequest {
  readonly sources: ScriptSources;
  readonly days: SourceDays;
  readonly maxRows: number;
}

export const freezeSources = Effect.fnUntraced(function* freezeSources(
  routines: Routines["Service"],
  { sources: { trackerIds, drafts = false }, days, maxRows }: FreezeRequest
) {
  const { declared, unknown } = declaredTrackersOf(
    yield* routines.list,
    trackerIds
  );
  if (unknown.length > 0) {
    return {
      _tag: "UnknownTrackers",
      trackerIds: unknown,
    } satisfies SourcesRead;
  }
  const byTracker = new Map(
    declared.map((found) => [found.tracker.trackerId, found])
  );
  const entryRows = yield* routines.entryRowsOf(
    declared.map(({ tracker }) => tracker.trackerId),
    drafts
  );
  const entries = entryRows.map((row): SnapshotEntry => {
    const found = byTracker.get(row.trackerId);
    return {
      id: row.entryId,
      trackerId: row.trackerId,
      trackerVersion: row.trackerVersion,
      day: row.period,
      loggedAt: row.createdAt,
      state: row.recordState,
      values: valuesInFieldUnitsOf(found?.tracker.fields ?? [], row.values),
      trustLevel:
        row.trustLevel === "untrusted" ||
        found?.routine.trustLevel === "untrusted"
          ? "untrusted"
          : "owner",
    };
  });
  const trackers = declared.map(snapshotTrackerOf);
  const dayStates = (yield* Effect.forEach(declared, (found) =>
    dayStatesOf(routines, found, days)
  )).flat();
  const rowCount = trackers.length + entries.length + dayStates.length;
  if (rowCount > maxRows) {
    return {
      _tag: "TooManyRows",
      rows: rowCount,
      limit: maxRows,
    } satisfies SourcesRead;
  }
  const rows: TrackerSnapshotRows = { trackers, entries, dayStates };
  return {
    _tag: "Frozen",
    frozen: {
      rows,
      rowIds: {
        trackers: trackers.map(({ id }) => id),
        entries: entries.map(({ id }) => id),
      },
      rowCount,
      trustLevel: runTrustOf(trackers, entries),
      snapshotHash: yield* sha256Hex(JSON.stringify(rows)),
    },
  } satisfies SourcesRead;
});
