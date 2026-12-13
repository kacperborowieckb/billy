import { and, eq } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { notes } from "../personal-agent/storage-schema.ts";
import { makeNoteReads } from "./note-reads.ts";
import { toNote } from "./note-row.ts";
import type { NoteState } from "./note-state.ts";
import type { TrustLevel } from "./note.ts";
import { columnsOfOpenLoop } from "./open-loop.ts";
import type { OpenLoop } from "./open-loop.ts";
import { UnknownNotes } from "./unknown-notes.ts";

export interface NoteChange {
  readonly text?: string | undefined;
  readonly openLoop?: OpenLoop | undefined;
  readonly trustLevel?: TrustLevel | undefined;
}

export const makeNoteRows = Effect.fnUntraced(function* makeNoteRows(
  ownerId: OwnerId
) {
  const { database } = yield* AgentStorage;
  const { recalledRowsOf } = yield* makeNoteReads(ownerId);

  const isOwnNote = (noteId: string) =>
    and(eq(notes.ownerId, ownerId), eq(notes.noteId, noteId));

  const ownNote = Effect.fnUntraced(function* ownNote(noteId: string) {
    const [row] = yield* recalledRowsOf([noteId]);
    if (row === undefined) {
      return yield* new UnknownNotes({ noteIds: [noteId] });
    }
    return toNote(row);
  });

  const writeColumns = Effect.fnUntraced(function* writeColumns(
    noteId: string,
    columns: Partial<typeof notes.$inferInsert>
  ) {
    const [row] = yield* database
      .update(notes)
      .set({
        ...columns,
        lastCheckedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .where(isOwnNote(noteId))
      .returning();
    if (row === undefined) {
      return yield* Effect.die("The Note is not found after the check");
    }
    return toNote(row);
  });

  const changeNote = (
    noteId: string,
    { text, openLoop, trustLevel }: NoteChange
  ) =>
    writeColumns(noteId, {
      ...(text === undefined ? {} : { text }),
      ...(trustLevel === undefined ? {} : { trustLevel }),
      ...(openLoop === undefined ? {} : columnsOfOpenLoop(openLoop)),
    });

  const replaceNote = (
    noteId: string,
    { text, trustLevel, openLoop }: NoteState
  ) =>
    writeColumns(noteId, {
      text,
      trustLevel,
      ...columnsOfOpenLoop(openLoop),
    });

  return { ownNote, changeNote, replaceNote };
});
