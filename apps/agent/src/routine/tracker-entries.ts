import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { DateTime, Effect, Option, Result } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { numberOfEntry } from "./entry-cells.ts";
import { routineLabelOf } from "./routine-presentation.ts";
import {
  checkInAnswers,
  entryRevisions,
  trackerEntries,
  trackers,
} from "./routine-schema.ts";
import { fieldsOfRoutine, trackerOfRoutine } from "./routine-tracker.ts";
import type { EntryOrigin, RecordState } from "./routine-values.ts";
import type { StoredRoutine } from "./routines.ts";
import {
  checkedValuesOf,
  decodeEntryValues,
  encodeEntryValues,
  shownValuesOf,
} from "./tracker-fields.ts";
import type { EntryValues, TrackerField } from "./tracker-fields.ts";
import { workoutDerivedValuesOf } from "./workout-set.ts";

type Database = AgentStorage["Service"]["database"];

type RoutineById = (
  routineId: string
) => Effect.Effect<Option.Option<StoredRoutine>, unknown>;

const maxListedEntries = 50;

export interface EntryToLog {
  readonly routineId: string;
  readonly period: string;
  readonly values: Readonly<Record<string, unknown>>;
}

export interface EntrySource {
  readonly recordState: RecordState;
  readonly trustLevel: TrustLevel;
}

export interface CheckedEntry {
  readonly fields: readonly TrackerField[];
  readonly values: EntryValues;
}

export interface LogRequest {
  readonly entries: readonly EntryToLog[];
  readonly sourceOf: (entry: CheckedEntry) => EntrySource;
  readonly origin: EntryOrigin;
  readonly sourceEventId: string;
}

export interface StoredEntry {
  readonly entryId: string;
  readonly routineId: string;
  readonly routineName: string;
  readonly period: string;
  readonly values: EntryValues;
  readonly shownValues: EntryValues;
  readonly derivedValues: Readonly<Record<string, string>>;
  readonly recordState: RecordState;
  readonly trustLevel: TrustLevel;
  readonly holdsOutsideText: boolean;
}

export type EntriesLogged =
  | { readonly _tag: "Logged"; readonly entries: readonly StoredEntry[] }
  | { readonly _tag: "Refused"; readonly problems: readonly string[] };

export interface EntryCorrection {
  readonly entryId: string;
  readonly values: Readonly<Record<string, unknown>>;
  readonly trustLevel: TrustLevel;
  readonly sourceEventId: string;
}

export type EntryCorrected =
  | { readonly _tag: "EntryGone" }
  | { readonly _tag: "Refused"; readonly problems: readonly string[] }
  | {
      readonly _tag: "Corrected";
      readonly before: StoredEntry;
      readonly entry: StoredEntry;
    };

export interface EntryQuery {
  readonly routineId: string;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly drafts: boolean;
}

type EntryRow = typeof trackerEntries.$inferSelect;

const storedEntryOf = (row: EntryRow, routine: StoredRoutine): StoredEntry => {
  const values = decodeEntryValues(row.values);
  const fields = fieldsOfRoutine(routine);
  return {
    entryId: row.entryId,
    routineId: row.routineId,
    routineName: routineLabelOf(routine),
    period: row.period,
    values,
    shownValues: shownValuesOf(fields, values),
    derivedValues: workoutDerivedValuesOf(
      fields,
      numberOfEntry(fields, values)
    ),
    recordState: row.recordState,
    trustLevel: row.trustLevel,
    holdsOutsideText:
      row.trustLevel === "untrusted" || routine.trustLevel === "untrusted",
  };
};

export const firstConfirmedEntryDay = sql<
  string | null
>`(SELECT min(${trackerEntries.period}) FROM ${trackerEntries} WHERE ${trackerEntries.trackerId} = ${trackers.trackerId} AND ${trackerEntries.recordState} = 'confirmed')`;

export const makeTrackerEntries = (database: Database, byId: RoutineById) => {
  const checkedEntry = Effect.fnUntraced(function* checkedEntry(
    entry: EntryToLog
  ) {
    const routine = yield* byId(entry.routineId);
    const tracker = Option.flatMap(routine, trackerOfRoutine);
    if (Option.isNone(routine) || Option.isNone(tracker)) {
      return Result.fail<readonly string[]>([
        `${entry.routineId} is not a Routine id`,
      ]);
    }
    return checkedValuesOf(tracker.value.fields, entry.values).pipe(
      Result.map((values) => ({
        entry,
        routine: routine.value,
        tracker: tracker.value,
        values,
      })),
      Result.mapError((problems) =>
        problems.map(
          (problem) => `${routineLabelOf(routine.value)}: ${problem}`
        )
      )
    );
  });

  const logOnce = Effect.fnUntraced(function* logOnce(request: LogRequest) {
    const checked = yield* Effect.forEach(request.entries, checkedEntry);
    const problems = checked.flatMap((result) =>
      Result.isFailure(result) ? result.failure : []
    );
    if (problems.length > 0) {
      return { _tag: "Refused", problems } satisfies EntriesLogged;
    }
    const now = DateTime.formatIso(yield* DateTime.now);
    const entries: StoredEntry[] = [];
    for (const result of checked) {
      if (Result.isSuccess(result)) {
        const { entry, routine, tracker, values } = result.success;
        const source = request.sourceOf({ fields: tracker.fields, values });
        const row: EntryRow = {
          entryId: crypto.randomUUID(),
          routineId: routine.routineId,
          trackerId: tracker.trackerId,
          trackerVersion: tracker.version,
          period: entry.period,
          values: encodeEntryValues(values),
          origin: request.origin,
          recordState: source.recordState,
          trustLevel: source.trustLevel,
          sourceEventId: request.sourceEventId,
          createdAt: now,
        };
        yield* database.insert(trackerEntries).values(row);
        entries.push(storedEntryOf(row, routine));
      }
    }
    return { _tag: "Logged", entries } satisfies EntriesLogged;
  });

  const log = (request: LogRequest) =>
    database.transaction(() => logOnce(request));

  const rowById = Effect.fnUntraced(function* rowById(entryId: string) {
    const [row] = yield* database
      .select()
      .from(trackerEntries)
      .where(eq(trackerEntries.entryId, entryId));
    return Option.fromNullishOr(row);
  });

  const entryWithRoutine = Effect.fnUntraced(function* entryWithRoutine(
    entryId: string
  ) {
    const row = yield* rowById(entryId);
    if (Option.isNone(row)) {
      return Option.none();
    }
    const routine = yield* byId(row.value.routineId);
    return Option.map(routine, (stored) => ({
      row: row.value,
      routine: stored,
    }));
  });

  const entryById = (entryId: string) =>
    entryWithRoutine(entryId).pipe(
      Effect.map(Option.map(({ row, routine }) => storedEntryOf(row, routine)))
    );

  const correctOnce = Effect.fnUntraced(function* correctOnce(
    request: EntryCorrection
  ) {
    const found = yield* entryWithRoutine(request.entryId);
    const tracker = Option.flatMap(found, ({ routine }) =>
      trackerOfRoutine(routine)
    );
    if (Option.isNone(found) || Option.isNone(tracker)) {
      return { _tag: "EntryGone" } satisfies EntryCorrected;
    }
    const { row, routine } = found.value;
    const merged = { ...decodeEntryValues(row.values), ...request.values };
    const values = checkedValuesOf(tracker.value.fields, merged);
    if (Result.isFailure(values)) {
      return {
        _tag: "Refused",
        problems: values.failure,
      } satisfies EntryCorrected;
    }
    const now = DateTime.formatIso(yield* DateTime.now);
    yield* database.insert(entryRevisions).values({
      revisionId: crypto.randomUUID(),
      entryId: row.entryId,
      routineId: row.routineId,
      trackerId: row.trackerId,
      values: row.values,
      sourceEventId: request.sourceEventId,
      revisedAt: now,
    });
    const corrected: EntryRow = {
      ...row,
      values: encodeEntryValues(values.success),
      trustLevel:
        request.trustLevel === "untrusted" ? "untrusted" : row.trustLevel,
    };
    yield* database
      .update(trackerEntries)
      .set({ values: corrected.values, trustLevel: corrected.trustLevel })
      .where(eq(trackerEntries.entryId, row.entryId));
    return {
      _tag: "Corrected",
      before: storedEntryOf(row, routine),
      entry: storedEntryOf(corrected, routine),
    } satisfies EntryCorrected;
  });

  const correct = (request: EntryCorrection) =>
    database.transaction(() => correctOnce(request));

  const deleteOnce = Effect.fnUntraced(function* deleteOnce(entryId: string) {
    const entry = yield* entryById(entryId);
    if (Option.isNone(entry)) {
      return entry;
    }
    yield* database
      .delete(entryRevisions)
      .where(eq(entryRevisions.entryId, entryId));
    yield* database
      .delete(checkInAnswers)
      .where(eq(checkInAnswers.entryId, entryId));
    yield* database
      .delete(trackerEntries)
      .where(eq(trackerEntries.entryId, entryId));
    return entry;
  });

  const deleteEntry = (entryId: string) =>
    database.transaction(() => deleteOnce(entryId));

  const confirmOnce = Effect.fnUntraced(function* confirmOnce(
    entryIds: readonly string[]
  ) {
    const rows = yield* database
      .update(trackerEntries)
      .set({ recordState: "confirmed" })
      .where(
        and(
          inArray(trackerEntries.entryId, [...entryIds]),
          eq(trackerEntries.recordState, "draft")
        )
      )
      .returning();
    const confirmed: StoredEntry[] = [];
    for (const row of rows) {
      const routine = yield* byId(row.routineId);
      if (Option.isSome(routine)) {
        confirmed.push(storedEntryOf(row, routine.value));
      }
    }
    return confirmed;
  });

  const confirm = (entryIds: readonly string[]) =>
    database.transaction(() => confirmOnce(entryIds));

  const entriesOf = Effect.fnUntraced(function* entriesOf(query: EntryQuery) {
    const routine = yield* byId(query.routineId);
    if (Option.isNone(routine)) {
      return Option.none<readonly StoredEntry[]>();
    }
    const filters: SQL[] = [eq(trackerEntries.routineId, query.routineId)];
    if (!query.drafts) {
      filters.push(eq(trackerEntries.recordState, "confirmed"));
    }
    if (query.from !== undefined) {
      filters.push(gte(trackerEntries.period, query.from));
    }
    if (query.to !== undefined) {
      filters.push(lte(trackerEntries.period, query.to));
    }
    const rows = yield* database
      .select()
      .from(trackerEntries)
      .where(and(...filters))
      .orderBy(desc(trackerEntries.period), asc(trackerEntries.createdAt))
      .limit(maxListedEntries);
    return Option.some(rows.map((row) => storedEntryOf(row, routine.value)));
  });

  const entryRowsOf = Effect.fnUntraced(function* entryRowsOf(
    trackerIds: readonly string[],
    drafts: boolean
  ) {
    const rows = yield* database
      .select()
      .from(trackerEntries)
      .where(
        and(
          inArray(trackerEntries.trackerId, [...trackerIds]),
          drafts ? undefined : eq(trackerEntries.recordState, "confirmed")
        )
      )
      .orderBy(
        asc(trackerEntries.period),
        asc(trackerEntries.createdAt),
        asc(trackerEntries.entryId)
      );
    return rows.map((row) => ({
      ...row,
      values: decodeEntryValues(row.values),
    }));
  });

  return {
    log,
    entryRowsOf,
    entryById,
    correct,
    deleteEntry,
    confirm,
    entriesOf,
  };
};
