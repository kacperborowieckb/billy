import { DateTime, Effect, Option, Schema } from "effect";

import type { Files } from "../file/files.ts";
import { journalRecordFieldsWithoutContent } from "../journal/journal-content.ts";
import type { Journal } from "../journal/journal.ts";
import { leastTrusted } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { Notes } from "../notes/notes.ts";
import { dayMeaningOf } from "../routine/day-meaning.ts";
import {
  addDays,
  localPeriodOf,
  PeriodSchema,
} from "../routine/routine-period.ts";
import type { Routines, StoredRoutine } from "../routine/routines.ts";
import { valuesInFieldUnitsOf } from "../routine/tracker-fields.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { snapshotRemindersOf } from "./snapshot-reminders.ts";
import type { ActiveSchedules } from "./snapshot-reminders.ts";
import type {
  SnapshotDayState,
  SnapshotEntry,
  SnapshotFileExtract,
  SnapshotJournalEntry,
  SnapshotNote,
  SnapshotRows,
  SnapshotTracker,
} from "./source-snapshot.ts";

const DayRangeSchema = Schema.Struct({
  from: Schema.optionalKey(PeriodSchema),
  to: Schema.optionalKey(PeriodSchema),
});

export const ScriptSourcesSchema = Schema.Struct({
  trackerIds: Schema.optionalKey(Schema.Array(Schema.String)),
  drafts: Schema.optionalKey(Schema.Boolean),
  notes: Schema.optionalKey(Schema.Boolean),
  fileExtracts: Schema.optionalKey(Schema.Boolean),
  journal: Schema.optionalKey(DayRangeSchema),
  reminders: Schema.optionalKey(Schema.Boolean),
});

export type ScriptSources = typeof ScriptSourcesSchema.Type;

export interface SnapshotStores {
  readonly routines: Routines["Service"];
  readonly notes: Notes["Service"];
  readonly files: Files["Service"];
  readonly journal: Journal["Service"];
  readonly schedules: ActiveSchedules;
}

export interface SourceDays {
  readonly today: string;
  readonly timeZone: DateTime.TimeZone;
}

export interface SnapshotRowIds {
  readonly trackers: readonly string[];
  readonly entries: readonly string[];
  readonly notes: readonly string[];
  readonly files: readonly string[];
  readonly journal: readonly number[];
  readonly reminders: readonly string[];
}

export interface FrozenSources {
  readonly rows: SnapshotRows;
  readonly rowIds: SnapshotRowIds;
  readonly rowCount: number;
  readonly trustLevel: TrustLevel;
  readonly readUntrustedFileText: boolean;
  readonly snapshotHash: string;
}

export const noFrozenSources: FrozenSources = {
  rows: {
    trackers: [],
    entries: [],
    dayStates: [],
    notes: null,
    fileExtracts: null,
    journal: null,
    reminders: null,
  },
  rowIds: {
    trackers: [],
    entries: [],
    notes: [],
    files: [],
    journal: [],
    reminders: [],
  },
  rowCount: 0,
  trustLevel: "owner",
  readUntrustedFileText: false,
  snapshotHash: "",
};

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
  rows: readonly { readonly trustLevel: TrustLevel }[]
): TrustLevel => leastTrusted(rows.map(({ trustLevel }) => trustLevel));

export interface FreezeRequest {
  readonly sources: ScriptSources;
  readonly days: SourceDays;
  readonly maxRows: number;
}

const localDayOf = (iso: string, timeZone: DateTime.TimeZone) =>
  localPeriodOf(DateTime.makeUnsafe(iso), timeZone);

const isInDays = (
  day: string,
  { from, to }: { readonly from?: string; readonly to?: string }
) => (from === undefined || day >= from) && (to === undefined || day <= to);

const snapshotNotesOf = Effect.fnUntraced(function* snapshotNotesOf(
  notes: Notes["Service"],
  { timeZone }: SourceDays
) {
  return (yield* notes.all).map((note): SnapshotNote => ({
    id: note.noteId,
    day: localDayOf(note.capturedAt, timeZone),
    capturedAt: note.capturedAt,
    text: note.text,
    url: note.url ?? null,
    trustLevel: note.trustLevel,
  }));
});

const snapshotFileExtractsOf = Effect.fnUntraced(
  function* snapshotFileExtractsOf(
    files: Files["Service"],
    { timeZone }: SourceDays
  ) {
    return (yield* files.list)
      .toSorted(
        (first, second) =>
          first.createdAt.localeCompare(second.createdAt) ||
          first.fileId.localeCompare(second.fileId)
      )
      .flatMap((file): SnapshotFileExtract[] =>
        file.extract === null
          ? []
          : [
              {
                id: file.fileId,
                name: file.name,
                kind: file.kind,
                day: localDayOf(file.createdAt, timeZone),
                receivedAt: file.createdAt,
                text: file.extract,
                trustLevel: file.trustLevel,
              },
            ]
      );
  }
);

const recordedBoundOf = (day: string | undefined, offsetDays: number) =>
  day === undefined ? undefined : `${addDays(day, offsetDays)}T00:00:00.000Z`;

const snapshotJournalOf = Effect.fnUntraced(function* snapshotJournalOf(
  journal: Journal["Service"],
  range: { readonly from?: string; readonly to?: string },
  { timeZone }: SourceDays
) {
  const entries = yield* journal.readRecordedBetween({
    from: recordedBoundOf(range.from, -1),
    before: recordedBoundOf(range.to, 2),
  });
  return entries.flatMap((entry): SnapshotJournalEntry[] => {
    const day = localDayOf(entry.recordedAt, timeZone);
    return isInDays(day, range)
      ? [
          {
            sequence: entry.sequence,
            kind: entry.record._tag,
            day,
            recordedAt: entry.recordedAt,
            fields: journalRecordFieldsWithoutContent(entry.record),
            trustLevel: "owner",
          },
        ]
      : [];
  });
});

interface TrackerRead {
  readonly declared: readonly DeclaredTracker[];
  readonly drafts: boolean;
  readonly days: SourceDays;
}

const trackerRowsOf = Effect.fnUntraced(function* trackerRowsOf(
  routines: Routines["Service"],
  { declared, drafts, days }: TrackerRead
) {
  const byTracker = new Map(
    declared.map((found) => [found.tracker.trackerId, found])
  );
  const entryRows =
    declared.length === 0
      ? []
      : yield* routines.entryRowsOf(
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
  const dayStates = (yield* Effect.forEach(declared, (found) =>
    dayStatesOf(routines, found, days)
  )).flat();
  return { trackers: declared.map(snapshotTrackerOf), entries, dayStates };
});

const rowCountOf = (rows: SnapshotRows) =>
  rows.trackers.length +
  rows.entries.length +
  rows.dayStates.length +
  (rows.notes?.length ?? 0) +
  (rows.fileExtracts?.length ?? 0) +
  (rows.journal?.length ?? 0) +
  (rows.reminders?.length ?? 0);

const rowIdsOf = (rows: SnapshotRows): SnapshotRowIds => ({
  trackers: rows.trackers.map(({ id }) => id),
  entries: rows.entries.map(({ id }) => id),
  notes: (rows.notes ?? []).map(({ id }) => id),
  files: (rows.fileExtracts ?? []).map(({ id }) => id),
  journal: (rows.journal ?? []).map(({ sequence }) => sequence),
  reminders: [...new Set((rows.reminders ?? []).map(({ id }) => id))],
});

const frozenOf = Effect.fnUntraced(function* frozenOf(rows: SnapshotRows) {
  const fileExtracts = rows.fileExtracts ?? [];
  return {
    rows,
    rowIds: rowIdsOf(rows),
    rowCount: rowCountOf(rows),
    trustLevel: runTrustOf([
      ...rows.trackers,
      ...rows.entries,
      ...(rows.notes ?? []),
      ...fileExtracts,
      ...(rows.journal ?? []),
      ...(rows.reminders ?? []),
    ]),
    readUntrustedFileText: fileExtracts.some(
      ({ trustLevel }) => trustLevel === "untrusted"
    ),
    snapshotHash: yield* sha256Hex(JSON.stringify(rows)),
  } satisfies FrozenSources;
});

export const freezeSources = Effect.fnUntraced(function* freezeSources(
  stores: SnapshotStores,
  { sources, days, maxRows }: FreezeRequest
) {
  const { declared, unknown } = declaredTrackersOf(
    yield* stores.routines.list,
    sources.trackerIds ?? []
  );
  if (unknown.length > 0) {
    return {
      _tag: "UnknownTrackers",
      trackerIds: unknown,
    } satisfies SourcesRead;
  }
  const trackerRows = yield* trackerRowsOf(stores.routines, {
    declared,
    drafts: sources.drafts ?? false,
    days,
  });
  const rows: SnapshotRows = {
    ...trackerRows,
    notes:
      sources.notes === true
        ? yield* snapshotNotesOf(stores.notes, days)
        : null,
    fileExtracts:
      sources.fileExtracts === true
        ? yield* snapshotFileExtractsOf(stores.files, days)
        : null,
    journal:
      sources.journal === undefined
        ? null
        : yield* snapshotJournalOf(stores.journal, sources.journal, days),
    reminders:
      sources.reminders === true
        ? snapshotRemindersOf(yield* stores.schedules.listActive, {
            now: yield* DateTime.now,
            timeZone: days.timeZone,
          })
        : null,
  };
  const rowCount = rowCountOf(rows);
  if (rowCount > maxRows) {
    return {
      _tag: "TooManyRows",
      rows: rowCount,
      limit: maxRows,
    } satisfies SourcesRead;
  }
  return {
    _tag: "Frozen",
    frozen: yield* frozenOf(rows),
  } satisfies SourcesRead;
});
