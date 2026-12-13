import { Effect } from "effect";

import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { makeNoteLinks } from "./note-links.ts";
import { makeNoteReads } from "./note-reads.ts";
import { makeNoteRows } from "./note-rows.ts";
import { isNoteInState } from "./note-state.ts";
import type { NoteEdit } from "./note-state.ts";
import { makeOpenLoopStore } from "./open-loop-store.ts";
import { isSameOpenLoop } from "./open-loop.ts";

export const makeNoteRestores = Effect.fnUntraced(function* makeNoteRestores(
  ownerId: OwnerId
) {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;
  const { linksOf, restoreLinks, removeLinks } = yield* makeNoteLinks(ownerId);
  const { isInReplacement } = yield* makeNoteReads(ownerId);
  const { ownNote, replaceNote } = yield* makeNoteRows(ownerId);
  const { journalOpenLoopChange } = yield* makeOpenLoopStore(ownerId);

  const isUnchangedSinceEdit = Effect.fnUntraced(
    function* isUnchangedSinceEdit({
      noteId,
      after,
      addedLinks,
      removedLinks,
    }: NoteEdit) {
      if (yield* isInReplacement(noteId)) {
        return false;
      }
      const current = yield* ownNote(noteId);
      const links = yield* linksOf(noteId);
      return (
        current.lastCheckedAt === after.checkedAt &&
        isNoteInState(current, after) &&
        addedLinks.every((added) =>
          links.some(
            (link) =>
              link.noteId === added.noteId && link.createdAt === added.createdAt
          )
        ) &&
        !removedLinks.some((removed) =>
          links.some((link) => link.noteId === removed.noteId)
        )
      );
    }
  );

  const journalRestoredOpenLoop = (
    eventId: string,
    { noteId, after, earlier }: NoteEdit
  ) => {
    const replaced = after.openLoop;
    const restored = earlier.openLoop;
    if (
      restored === undefined ||
      (replaced !== undefined && isSameOpenLoop(replaced, restored))
    ) {
      return Effect.void;
    }
    return restored._tag === "Closed"
      ? journal.append({
          _tag: "OpenLoopClosed",
          eventId,
          noteId,
          reason: restored.reason,
        })
      : journalOpenLoopChange(eventId, noteId, {
          openLoop: restored,
          record:
            replaced?._tag === "Open" ? "OpenLoopChanged" : "OpenLoopOpened",
        });
  };

  const writeRestore = Effect.fnUntraced(function* writeRestore(
    edit: NoteEdit,
    eventId: string
  ) {
    const { noteId, earlier, addedLinks, removedLinks } = edit;
    if (!(yield* isUnchangedSinceEdit(edit))) {
      return false;
    }
    yield* replaceNote(noteId, earlier);
    yield* removeLinks(
      noteId,
      addedLinks.map((link) => link.noteId)
    );
    yield* restoreLinks(noteId, removedLinks);
    yield* journal.append({
      _tag: "NoteUpdated",
      eventId,
      noteId,
      change: "restored",
    });
    yield* journalRestoredOpenLoop(eventId, edit);
    return true;
  });

  const restoreIfUnchanged = (edit: NoteEdit, eventId: string) =>
    database.transaction(() => writeRestore(edit, eventId));

  return { isUnchangedSinceEdit, restoreIfUnchanged };
});
