import { eq } from "drizzle-orm";
import { Effect } from "effect";

import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { notes } from "../personal-agent/storage-schema.ts";
import { makeNoteLinks } from "./note-links.ts";
import { makeNoteReads } from "./note-reads.ts";
import type { NoteReplacement } from "./note-state.ts";
import { hasActiveScheduleAbout } from "./schedules-about-note.ts";
import { UnknownNotes } from "./unknown-notes.ts";

export interface ReplaceRequest {
  readonly noteId: string;
  readonly replacedByNoteId: string;
  readonly eventId: string;
}

export type ReplaceRefusal =
  | "same_note"
  | "already_replaced"
  | "replacing_note_is_replaced"
  | "open_open_loop"
  | "active_schedule";

export type NoteReplace =
  | { readonly _tag: "Replaced"; readonly replacement: NoteReplacement }
  | { readonly _tag: "Refused"; readonly reason: ReplaceRefusal };

type NoteRow = typeof notes.$inferSelect;

export const makeNoteReplacements = Effect.fnUntraced(
  function* makeNoteReplacements(ownerId: OwnerId) {
    const storage = yield* AgentStorage;
    const { database } = storage;
    const journal = yield* Journal;
    const { storedRowOf } = yield* makeNoteReads(ownerId);
    const { linksOf, restoreLinks, removeLinks } =
      yield* makeNoteLinks(ownerId);

    const requireRow = Effect.fnUntraced(function* requireRow(noteId: string) {
      const row = yield* storedRowOf(noteId);
      return row === undefined
        ? yield* new UnknownNotes({ noteIds: [noteId] })
        : row;
    });

    const refusalOf = Effect.fnUntraced(function* refusalOf(
      replaced: NoteRow,
      replacing: NoteRow
    ): Effect.fn.Return<ReplaceRefusal | undefined, unknown, AgentStorage> {
      if (replaced.noteId === replacing.noteId) {
        return "same_note";
      }
      if (replaced.replacedByNoteId !== null) {
        return "already_replaced";
      }
      if (replacing.replacedByNoteId !== null) {
        return "replacing_note_is_replaced";
      }
      if (replaced.openLoopState === "open") {
        return "open_open_loop";
      }
      return (yield* hasActiveScheduleAbout(replaced.noteId))
        ? "active_schedule"
        : undefined;
    });

    const pointTo = (noteId: string, replacedByNoteId: string | null) =>
      database
        .update(notes)
        .set({ replacedByNoteId })
        .where(eq(notes.noteId, noteId));

    const writeReplace = Effect.fnUntraced(function* writeReplace({
      noteId,
      replacedByNoteId,
      eventId,
    }: ReplaceRequest) {
      const replaced = yield* requireRow(noteId);
      const replacing = yield* requireRow(replacedByNoteId);
      const reason = yield* refusalOf(replaced, replacing);
      if (reason !== undefined) {
        return { _tag: "Refused", reason } satisfies NoteReplace;
      }
      const linkedBefore = (yield* linksOf(replacedByNoteId)).map(
        (link) => link.noteId
      );
      const addedLinks = (yield* linksOf(noteId)).filter(
        (link) =>
          link.noteId !== replacedByNoteId &&
          !linkedBefore.includes(link.noteId)
      );
      yield* restoreLinks(replacedByNoteId, addedLinks);
      yield* pointTo(noteId, replacedByNoteId);
      yield* journal.append({
        _tag: "NoteReplaced",
        eventId,
        noteId,
        replacedByNoteId,
      });
      return {
        _tag: "Replaced",
        replacement: {
          noteId,
          text: replaced.text,
          replacedByNoteId,
          replacingText: replacing.text,
          replacingCheckedAt: replacing.lastCheckedAt,
          addedLinks,
        },
      } satisfies NoteReplace;
    });

    const isUnchangedSinceReplace = Effect.fnUntraced(
      function* isUnchangedSinceReplace({
        noteId,
        replacedByNoteId,
        replacingCheckedAt,
        addedLinks,
      }: NoteReplacement) {
        const replaced = yield* storedRowOf(noteId);
        const replacing = yield* storedRowOf(replacedByNoteId);
        const links = yield* linksOf(replacedByNoteId);
        return (
          replaced?.replacedByNoteId === replacedByNoteId &&
          replacing?.replacedByNoteId === null &&
          replacing.lastCheckedAt === replacingCheckedAt &&
          addedLinks.every((added) =>
            links.some(
              (link) =>
                link.noteId === added.noteId &&
                link.createdAt === added.createdAt
            )
          )
        );
      }
    );

    const writeRestoreReplaced = Effect.fnUntraced(
      function* writeRestoreReplaced(
        replacement: NoteReplacement,
        eventId: string
      ) {
        if (!(yield* isUnchangedSinceReplace(replacement))) {
          return false;
        }
        const { noteId, replacedByNoteId, addedLinks } = replacement;
        yield* pointTo(noteId, null);
        yield* removeLinks(
          replacedByNoteId,
          addedLinks.map((link) => link.noteId)
        );
        yield* journal.append({
          _tag: "NoteUpdated",
          eventId,
          noteId,
          change: "restored",
        });
        return true;
      }
    );

    const replace = (request: ReplaceRequest) =>
      database.transaction(() =>
        writeReplace(request).pipe(Effect.provideService(AgentStorage, storage))
      );

    const restoreReplacedIfUnchanged = (
      replacement: NoteReplacement,
      eventId: string
    ) => database.transaction(() => writeRestoreReplaced(replacement, eventId));

    return { replace, isUnchangedSinceReplace, restoreReplacedIfUnchanged };
  }
);
