import { Effect, Option } from "effect";

import { isNoteInState, noteStateOf } from "../notes/note-state.ts";
import { Notes } from "../notes/notes.ts";
import type { Note } from "../notes/notes.ts";
import type {
  MadeChange,
  MemoryInReview,
  NoteComparison,
} from "./memory-change-check.ts";
import { NightReviewStore } from "./night-review-store.ts";
import type { ReplaceNote } from "./replace-note-change.ts";

const isComparedPair =
  ({ note, replacedBy }: ReplaceNote) =>
  ({ note: compared, similarNotes }: NoteComparison) =>
    (compared === note && similarNotes.includes(replacedBy)) ||
    (compared === replacedBy && similarNotes.includes(note));

const isUndonePair = Effect.fnUntraced(function* isUndonePair(
  noteIds: readonly string[]
) {
  const store = yield* NightReviewStore;
  return (yield* store.undoneChanges("replace")).some((undone) =>
    noteIds.every((noteId) => undone.noteIds.includes(noteId))
  );
});

const areAsRead = Effect.fnUntraced(function* areAsRead(read: readonly Note[]) {
  const notes = yield* Notes;
  const current = yield* notes.byIds(read.map(({ noteId }) => noteId));
  return read.every((note) =>
    current.some(
      (now) =>
        now.noteId === note.noteId &&
        now.lastCheckedAt === note.lastCheckedAt &&
        isNoteInState(now, noteStateOf(note))
    )
  );
});

export const replaceNote = Effect.fnUntraced(function* replaceNote(
  { notes: notesInReview, noteComparisons }: MemoryInReview,
  change: ReplaceNote,
  runEventId: string
) {
  const replaced = notesInReview.get(change.note);
  const replacing = notesInReview.get(change.replacedBy);
  if (
    replaced === undefined ||
    replacing === undefined ||
    !noteComparisons.some(isComparedPair(change))
  ) {
    return Option.none<MadeChange>();
  }
  const noteIds = [replaced.noteId, replacing.noteId];
  if (
    !(yield* areAsRead([replaced, replacing])) ||
    (yield* isUndonePair(noteIds))
  ) {
    return Option.none<MadeChange>();
  }
  const notes = yield* Notes;
  const made = yield* notes.replace({
    noteId: replaced.noteId,
    replacedByNoteId: replacing.noteId,
    eventId: runEventId,
  });
  return made._tag === "Refused"
    ? Option.none<MadeChange>()
    : Option.some<MadeChange>({
        noteIds,
        inverse: { _tag: "RestoreReplacedNote", ...made.replacement },
      });
});
