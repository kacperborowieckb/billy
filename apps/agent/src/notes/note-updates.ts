import { Effect } from "effect";

import {
  savedTexts,
  trustLevelOfSavedValues,
} from "../approval/saved-value-trust.ts";
import type { SavingRun } from "../approval/saved-value-trust.ts";
import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { changeOfUpdate } from "./change-of-update.ts";
import { makeNoteLinks, uniqueNoteIds } from "./note-links.ts";
import { makeNoteRows } from "./note-rows.ts";
import { noteStateOf } from "./note-state.ts";
import type { NoteEdit } from "./note-state.ts";
import type { Note } from "./notes.ts";
import { openLoopChangeOf } from "./open-loop-change.ts";
import type { OpenLoopRequest } from "./open-loop-change.ts";
import { makeOpenLoopStore } from "./open-loop-store.ts";
import type { OpenLoop } from "./open-loop.ts";

export interface UpdateRequest {
  readonly noteId: string;
  readonly eventId: string;
  readonly text?: string | undefined;
  readonly linkedNoteIds?: readonly string[] | undefined;
  readonly unlinkedNoteIds?: readonly string[] | undefined;
  readonly openLoop?: OpenLoopRequest | undefined;
  readonly savingRun: SavingRun;
}

export interface Update {
  readonly note: Note;
  readonly linkedNoteIds: readonly string[];
  readonly edit: NoteEdit | undefined;
}

const writesUntrustedText = (
  written: readonly (string | undefined)[],
  run: SavingRun
) => {
  const saved = savedTexts(written);
  return (
    saved.length > 0 && trustLevelOfSavedValues(saved, run) === "untrusted"
  );
};

const newKindOf = (
  stored: OpenLoop | undefined,
  written: OpenLoop | undefined
) =>
  written === undefined || written.kind === stored?.kind
    ? undefined
    : written.kind;

export const makeNoteUpdates = Effect.fnUntraced(function* makeNoteUpdates(
  ownerId: OwnerId
) {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;
  const { requireOwnNotes, linksOf, linkedNoteIdsOf, addLinks, removeLinks } =
    yield* makeNoteLinks(ownerId);
  const { ownNote, changeNote } = yield* makeNoteRows(ownerId);
  const { journalOpenLoopChange } = yield* makeOpenLoopStore(ownerId);

  const writeUpdate = Effect.fnUntraced(function* writeUpdate(
    request: UpdateRequest
  ) {
    const { noteId, eventId } = request;
    const current = yield* ownNote(noteId);
    const requestedLinks = uniqueNoteIds(request.linkedNoteIds);
    const requestedUnlinks = uniqueNoteIds(request.unlinkedNoteIds);
    yield* requireOwnNotes([...requestedLinks, ...requestedUnlinks]);
    const linksBefore = yield* linksOf(noteId);
    const linkedBefore = linksBefore.map((link) => link.noteId);
    const newLinks = requestedLinks.filter(
      (linkedId) => linkedId !== noteId && !linkedBefore.includes(linkedId)
    );
    const goneLinks = requestedUnlinks.filter((linkedId) =>
      linkedBefore.includes(linkedId)
    );
    const text =
      request.text === undefined || request.text === current.text
        ? undefined
        : request.text;
    const openLoopChange =
      request.openLoop === undefined
        ? undefined
        : openLoopChangeOf(current.openLoop, request.openLoop);
    const change = changeOfUpdate({
      textChanged: text !== undefined,
      linksChanged: newLinks.length + goneLinks.length > 0,
    });
    if (change === undefined && openLoopChange === undefined) {
      return {
        note: current,
        linkedNoteIds: yield* linkedNoteIdsOf(noteId),
        edit: undefined,
      } satisfies Update;
    }
    const note = yield* changeNote(noteId, {
      text,
      openLoop: openLoopChange?.openLoop,
      trustLevel: writesUntrustedText(
        [text, newKindOf(current.openLoop, openLoopChange?.openLoop)],
        request.savingRun
      )
        ? "untrusted"
        : undefined,
    });
    yield* addLinks(noteId, newLinks);
    yield* removeLinks(noteId, goneLinks);
    if (change !== undefined) {
      yield* journal.append({ _tag: "NoteUpdated", eventId, noteId, change });
    }
    if (openLoopChange !== undefined) {
      yield* journalOpenLoopChange(eventId, noteId, openLoopChange);
    }
    const linksAfter = yield* linksOf(noteId);
    return {
      note,
      linkedNoteIds: yield* linkedNoteIdsOf(noteId),
      edit: {
        noteId,
        earlier: noteStateOf(current),
        after: { ...noteStateOf(note), checkedAt: note.lastCheckedAt },
        addedLinks: linksAfter.filter((link) => newLinks.includes(link.noteId)),
        removedLinks: linksBefore.filter((link) =>
          goneLinks.includes(link.noteId)
        ),
      },
    } satisfies Update;
  });

  const update = (request: UpdateRequest) =>
    database.transaction(() => writeUpdate(request));

  return { update };
});
