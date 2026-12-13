import { and, count, eq, isNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Effect } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { notes } from "../personal-agent/storage-schema.ts";

export const makeNoteReads = Effect.fnUntraced(function* makeNoteReads(
  ownerId: OwnerId
) {
  const { database } = yield* AgentStorage;

  const isOwn = eq(notes.ownerId, ownerId);
  const isRecalled = and(isOwn, isNull(notes.replacedByNoteId));

  const recalledRows = (condition?: SQL) =>
    database.select().from(notes).where(and(isRecalled, condition));

  const recalledRowsOf = (noteIds: readonly string[]) =>
    recalledRows(
      sql`${notes.noteId} IN (SELECT value FROM json_each(${JSON.stringify(noteIds)}))`
    );

  const recalledNoteIds = (condition?: SQL) =>
    database
      .select({ noteId: notes.noteId })
      .from(notes)
      .where(and(isRecalled, condition));

  const countRecalled = (condition: SQL) =>
    database
      .select({ total: count() })
      .from(notes)
      .where(and(isRecalled, condition))
      .pipe(Effect.map(([counted]) => counted?.total ?? 0));

  const storedRowOf = (noteId: string) =>
    database
      .select()
      .from(notes)
      .where(and(isOwn, eq(notes.noteId, noteId)))
      .pipe(Effect.map(([row]) => row));

  const isInReplacement = Effect.fnUntraced(function* isInReplacement(
    noteId: string
  ) {
    const row = yield* storedRowOf(noteId);
    if (row !== undefined && row.replacedByNoteId !== null) {
      return true;
    }
    const replaced = yield* database
      .select({ noteId: notes.noteId })
      .from(notes)
      .where(and(isOwn, eq(notes.replacedByNoteId, noteId)))
      .limit(1);
    return replaced.length > 0;
  });

  return {
    recalledRows,
    recalledRowsOf,
    recalledNoteIds,
    countRecalled,
    storedRowOf,
    isInReplacement,
  };
});
