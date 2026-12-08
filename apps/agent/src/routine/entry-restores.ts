import { and, asc, eq } from "drizzle-orm";
import { Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { isSameEntryRecord } from "./entry-state.ts";
import type { EntryChange, EntryRecord } from "./entry-state.ts";
import {
  checkInAnswers,
  entryRevisions,
  routines,
  trackerEntries,
} from "./routine-schema.ts";

type Database = AgentStorage["Service"]["database"];

export const makeEntryRestores = (database: Database) => {
  const entryRecordOf = Effect.fnUntraced(function* entryRecordOf(
    entryId: string
  ) {
    const [row] = yield* database
      .select()
      .from(trackerEntries)
      .where(eq(trackerEntries.entryId, entryId));
    if (row === undefined) {
      return Option.none<EntryRecord>();
    }
    return Option.some<EntryRecord>({
      row,
      revisions: yield* database
        .select()
        .from(entryRevisions)
        .where(eq(entryRevisions.entryId, entryId))
        .orderBy(asc(entryRevisions.revisionId)),
      checkInAnswers: yield* database
        .select()
        .from(checkInAnswers)
        .where(eq(checkInAnswers.entryId, entryId))
        .orderBy(
          asc(checkInAnswers.routineVersion),
          asc(checkInAnswers.period)
        ),
    });
  });

  const hasRoutine = Effect.fnUntraced(function* hasRoutine(routineId: string) {
    const [row] = yield* database
      .select({ routineId: routines.routineId })
      .from(routines)
      .where(eq(routines.routineId, routineId));
    return row !== undefined;
  });

  const isAnswerSlotFree = Effect.fnUntraced(function* isAnswerSlotFree({
    routineId,
    routineVersion,
    period,
  }: EntryRecord["checkInAnswers"][number]) {
    const [row] = yield* database
      .select({ entryId: checkInAnswers.entryId })
      .from(checkInAnswers)
      .where(
        and(
          eq(checkInAnswers.routineId, routineId),
          eq(checkInAnswers.routineVersion, routineVersion),
          eq(checkInAnswers.period, period)
        )
      );
    return row === undefined;
  });

  const canPutBack = Effect.fnUntraced(function* canPutBack({
    row,
    checkInAnswers: answers,
  }: EntryRecord) {
    const free = yield* Effect.forEach(answers, isAnswerSlotFree);
    return (yield* hasRoutine(row.routineId)) && free.every(Boolean);
  });

  const isEntryUnchanged = Effect.fnUntraced(function* isEntryUnchanged({
    entryId,
    earlier,
    after,
  }: EntryChange) {
    const current = yield* entryRecordOf(entryId);
    if (after !== undefined) {
      return Option.exists(current, (record) =>
        isSameEntryRecord(record, after)
      );
    }
    return (
      Option.isNone(current) &&
      earlier !== undefined &&
      (yield* canPutBack(earlier))
    );
  });

  const areEntriesUnchanged = (changes: readonly EntryChange[]) =>
    Effect.forEach(changes, isEntryUnchanged).pipe(
      Effect.map((unchanged) => unchanged.every(Boolean))
    );

  const replaceEntry = Effect.fnUntraced(function* replaceEntry({
    entryId,
    earlier,
  }: EntryChange) {
    yield* database
      .delete(entryRevisions)
      .where(eq(entryRevisions.entryId, entryId));
    yield* database
      .delete(checkInAnswers)
      .where(eq(checkInAnswers.entryId, entryId));
    yield* database
      .delete(trackerEntries)
      .where(eq(trackerEntries.entryId, entryId));
    if (earlier === undefined) {
      return;
    }
    yield* database.insert(trackerEntries).values(earlier.row);
    for (const revision of earlier.revisions) {
      yield* database.insert(entryRevisions).values(revision);
    }
    for (const answer of earlier.checkInAnswers) {
      yield* database.insert(checkInAnswers).values(answer);
    }
  });

  const restoreEntriesIfUnchanged = (changes: readonly EntryChange[]) =>
    database.transaction(() =>
      Effect.gen(function* restoreEntriesEffect() {
        if (!(yield* areEntriesUnchanged(changes))) {
          return false;
        }
        yield* Effect.forEach(changes, replaceEntry, { discard: true });
        return true;
      })
    );

  return { entryRecordOf, areEntriesUnchanged, restoreEntriesIfUnchanged };
};
