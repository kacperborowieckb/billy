import { and, eq } from "drizzle-orm";
import { Effect } from "effect";

import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { notes, schedules } from "../personal-agent/storage-schema.ts";
import { scheduleOpenLoops } from "../schedule/schedule-open-loops-schema.ts";
import { makeNoteLinks } from "./note-links.ts";
import { makeNoteReads } from "./note-reads.ts";
import { toNote } from "./note-row.ts";
import { isNoteInState, noteStateOf } from "./note-state.ts";
import type { NoteCapture, NoteLink } from "./note-state.ts";
import type { Note } from "./notes.ts";
import { hasActiveScheduleAbout } from "./schedules-about-note.ts";

const isSameLinks = (
  current: readonly NoteLink[],
  captured: readonly NoteLink[]
) =>
  current.length === captured.length &&
  captured.every((expected) =>
    current.some(
      (link) =>
        link.noteId === expected.noteId && link.createdAt === expected.createdAt
    )
  );

export const makeNoteRemovals = Effect.fnUntraced(function* makeNoteRemovals(
  ownerId: OwnerId
) {
  const storage = yield* AgentStorage;
  const { database } = storage;
  const journal = yield* Journal;
  const { linksOf } = yield* makeNoteLinks(ownerId);
  const { storedRowOf, isInReplacement } = yield* makeNoteReads(ownerId);

  const isOwnNote = (noteId: string) =>
    and(eq(notes.ownerId, ownerId), eq(notes.noteId, noteId));

  const captureStateOf = Effect.fnUntraced(function* captureStateOf(
    note: Note
  ) {
    return {
      noteId: note.noteId,
      after: { ...noteStateOf(note), checkedAt: note.lastCheckedAt },
      links: yield* linksOf(note.noteId),
    } satisfies NoteCapture;
  });

  const isUnchangedSinceCapture = Effect.fnUntraced(
    function* isUnchangedSinceCapture({ noteId, after, links }: NoteCapture) {
      const row = yield* storedRowOf(noteId);
      if (row === undefined || (yield* isInReplacement(noteId))) {
        return false;
      }
      const note = toNote(row);
      return (
        !(yield* hasActiveScheduleAbout(noteId)) &&
        note.lastCheckedAt === after.checkedAt &&
        isNoteInState(note, after) &&
        isSameLinks(yield* linksOf(noteId), links)
      );
    },
    Effect.provideService(AgentStorage, storage)
  );

  const writeRemoval = Effect.fnUntraced(function* writeRemoval(
    capture: NoteCapture,
    eventId: string
  ) {
    const { noteId } = capture;
    if (!(yield* isUnchangedSinceCapture(capture))) {
      return false;
    }
    yield* database
      .delete(scheduleOpenLoops)
      .where(eq(scheduleOpenLoops.noteId, noteId));
    yield* database
      .update(schedules)
      .set({ noteId: null })
      .where(eq(schedules.noteId, noteId));
    yield* database.delete(notes).where(isOwnNote(noteId));
    yield* journal.append({
      _tag: "NoteUpdated",
      eventId,
      noteId,
      change: "removed",
    });
    return true;
  });

  const removeIfUnchanged = (capture: NoteCapture, eventId: string) =>
    database.transaction(() => writeRemoval(capture, eventId));

  return { captureStateOf, isUnchangedSinceCapture, removeIfUnchanged };
});
