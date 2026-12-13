import { and, eq, or } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { noteLinks } from "../personal-agent/storage-schema.ts";
import { makeNoteReads } from "./note-reads.ts";
import { toNote } from "./note-row.ts";
import type { NoteLink } from "./note-state.ts";
import { UnknownNotes } from "./unknown-notes.ts";

export const maxLinkedNotesPerMatch = 5;

export const uniqueNoteIds = (noteIds: readonly string[] | undefined) =>
  noteIds === undefined ? [] : [...new Set(noteIds)];

const orderedPair = (noteId: string, otherNoteId: string) =>
  noteId < otherNoteId
    ? { fromNoteId: noteId, toNoteId: otherNoteId }
    : { fromNoteId: otherNoteId, toNoteId: noteId };

const linkedNoteIdOf = (noteId: string, link: typeof noteLinks.$inferSelect) =>
  link.fromNoteId === noteId ? link.toNoteId : link.fromNoteId;

export const makeNoteLinks = Effect.fnUntraced(function* makeNoteLinks(
  ownerId: OwnerId
) {
  const { database } = yield* AgentStorage;
  const { recalledRowsOf } = yield* makeNoteReads(ownerId);

  const requireOwnNotes = Effect.fnUntraced(function* requireOwnNotes(
    noteIds: readonly string[]
  ) {
    if (noteIds.length === 0) {
      return;
    }
    const rows = yield* recalledRowsOf(noteIds);
    const found = new Set(rows.map((row) => row.noteId));
    const missing = noteIds.filter((noteId) => !found.has(noteId));
    if (missing.length > 0) {
      return yield* new UnknownNotes({ noteIds: missing });
    }
  });

  const linksOf = (noteId: string) =>
    database
      .select()
      .from(noteLinks)
      .where(
        or(eq(noteLinks.fromNoteId, noteId), eq(noteLinks.toNoteId, noteId))
      )
      .pipe(
        Effect.map((links) =>
          links
            .toSorted(
              (left, right) =>
                right.createdAt.localeCompare(left.createdAt) ||
                linkedNoteIdOf(noteId, left).localeCompare(
                  linkedNoteIdOf(noteId, right)
                )
            )
            .map((link): NoteLink => ({
              noteId: linkedNoteIdOf(noteId, link),
              createdAt: link.createdAt,
            }))
        )
      );

  const linkedRowsOf = Effect.fnUntraced(function* linkedRowsOf(
    noteId: string
  ) {
    const links = yield* linksOf(noteId);
    const rows = yield* recalledRowsOf(links.map((link) => link.noteId));
    return links.flatMap((link) =>
      rows.filter((row) => row.noteId === link.noteId)
    );
  });

  const linkedNoteIdsOf = (noteId: string) =>
    linkedRowsOf(noteId).pipe(
      Effect.map((rows) => rows.map((row) => row.noteId))
    );

  const linkedNotesOf = Effect.fnUntraced(function* linkedNotesOf(
    noteId: string,
    offset: number
  ) {
    const rows = yield* linkedRowsOf(noteId);
    return {
      linkedNotes: rows
        .slice(offset, offset + maxLinkedNotesPerMatch)
        .map(toNote),
      linkedNoteCount: rows.length,
    };
  });

  const addLinks = Effect.fnUntraced(function* addLinks(
    noteId: string,
    otherNoteIds: readonly string[]
  ) {
    const createdAt = DateTime.formatIso(yield* DateTime.now);
    const values = otherNoteIds
      .filter((otherNoteId) => otherNoteId !== noteId)
      .map((otherNoteId) => ({
        ...orderedPair(noteId, otherNoteId),
        createdAt,
      }));
    if (values.length > 0) {
      yield* database.insert(noteLinks).values(values).onConflictDoNothing();
    }
  });

  const restoreLinks = (noteId: string, links: readonly NoteLink[]) =>
    Effect.forEach(
      links,
      (link) =>
        database
          .insert(noteLinks)
          .values({
            ...orderedPair(noteId, link.noteId),
            createdAt: link.createdAt,
          })
          .onConflictDoNothing(),
      { discard: true }
    );

  const removeLinks = (noteId: string, otherNoteIds: readonly string[]) =>
    Effect.forEach(
      otherNoteIds,
      (otherNoteId) => {
        const { fromNoteId, toNoteId } = orderedPair(noteId, otherNoteId);
        return database
          .delete(noteLinks)
          .where(
            and(
              eq(noteLinks.fromNoteId, fromNoteId),
              eq(noteLinks.toNoteId, toNoteId)
            )
          );
      },
      { discard: true }
    );

  return {
    requireOwnNotes,
    linksOf,
    linkedNoteIdsOf,
    linkedNotesOf,
    addLinks,
    restoreLinks,
    removeLinks,
  };
});
