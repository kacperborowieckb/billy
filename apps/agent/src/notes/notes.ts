import {
  and,
  asc,
  eq,
  gt,
  inArray,
  lt,
  lte,
  ne,
  notInArray,
  or,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";

import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { notes } from "../personal-agent/storage-schema.ts";
import { makeNoteLinks, uniqueNoteIds } from "./note-links.ts";
import { makeNoteReads } from "./note-reads.ts";
import { makeNoteRemovals } from "./note-removals.ts";
import { makeNoteReplacements } from "./note-replacements.ts";
import { makeNoteRestores } from "./note-restores.ts";
import { toNote } from "./note-row.ts";
import { hashOfNoteText } from "./note-text-hash.ts";
import { makeNoteUpdates } from "./note-updates.ts";
import { normalizeNoteText } from "./note.ts";
import type { NoteSource, NoteSourceLocation, TrustLevel } from "./note.ts";
import {
  anyWordMatchOf,
  bestMatchesUpTo,
  bestMatchFirst,
  exactMatchesOf,
  matchesQuery,
  notesFts,
  wordFormMatchesOf,
} from "./notes-fts.ts";
import type { MatchesBestFirst } from "./notes-fts.ts";
import { openLoopChangeOf, openOpenLoopOf } from "./open-loop-change.ts";
import type { OpenLoopRequest } from "./open-loop-change.ts";
import { makeOpenLoopStore } from "./open-loop-store.ts";
import { columnsOfOpenLoop } from "./open-loop.ts";
import type { OpenLoop } from "./open-loop.ts";

export interface Note {
  readonly noteId: string;
  readonly text: string;
  readonly url: string | undefined;
  readonly source: NoteSourceLocation;
  readonly trustLevel: TrustLevel;
  readonly capturedAt: string;
  readonly lastCheckedAt: string;
  readonly openLoop: OpenLoop | undefined;
}

export interface CaptureRequest {
  readonly text: string;
  readonly url?: string | undefined;
  readonly source: NoteSource;
  readonly linkedNoteIds?: readonly string[] | undefined;
  readonly openLoop?: OpenLoopRequest | undefined;
}

export interface RecalledNote extends Note {
  readonly linkedNotes: readonly Note[];
  readonly linkedNoteCount: number;
}

export interface SearchRequest {
  readonly query: string;
  readonly limit: number;
}

export type NotePosition = Readonly<Record<"checkedAt" | "noteId", string>>;

export interface ChangedNotesRequest {
  readonly trustLevel: TrustLevel;
  readonly after: NotePosition | undefined;
  readonly through: NotePosition | undefined;
  readonly limit: number;
}

export const positionOfNote = ({
  lastCheckedAt,
  noteId,
}: Note): NotePosition => ({ checkedAt: lastCheckedAt, noteId });

const isAfterPosition = ({ checkedAt, noteId }: NotePosition) =>
  or(
    gt(notes.lastCheckedAt, checkedAt),
    and(eq(notes.lastCheckedAt, checkedAt), gt(notes.noteId, noteId))
  );

const isUpToPosition = ({ checkedAt, noteId }: NotePosition) =>
  or(
    lt(notes.lastCheckedAt, checkedAt),
    and(eq(notes.lastCheckedAt, checkedAt), lte(notes.noteId, noteId))
  );

const holdsOnlyOwnerNotes = (found: readonly Note[]) =>
  found.length > 0 && found.every(({ trustLevel }) => trustLevel === "owner");

const otherNotesWithNoLowerTrust = (found: readonly Note[]) =>
  and(
    notInArray(
      notes.noteId,
      found.map(({ noteId }) => noteId)
    ),
    holdsOnlyOwnerNotes(found) ? eq(notes.trustLevel, "owner") : undefined
  );

export interface Capture {
  readonly note: Note;
  readonly alreadyKept: boolean;
  readonly linkedNoteIds: readonly string[];
}

export const isStillKeptAs = (
  { note, linkedNoteIds }: Capture,
  request: Omit<CaptureRequest, "source">
) =>
  normalizeNoteText(note.text) === normalizeNoteText(request.text) &&
  (request.url === undefined || note.url === request.url) &&
  (request.openLoop === undefined ||
    openLoopChangeOf(note.openLoop, request.openLoop) === undefined) &&
  (request.linkedNoteIds ?? []).every((noteId) =>
    linkedNoteIds.includes(noteId)
  );

export interface ListedNote extends Note {
  readonly linkedNoteIds: readonly string[];
}

const makeNotes = (ownerId: OwnerId) =>
  Effect.gen(function* makeNotesEffect() {
    const { database } = yield* AgentStorage;
    const journal = yield* Journal;
    const { recalledRows, recalledRowsOf, recalledNoteIds } =
      yield* makeNoteReads(ownerId);
    const { requireOwnNotes, linkedNoteIdsOf, linkedNotesOf, addLinks } =
      yield* makeNoteLinks(ownerId);
    const {
      journalOpenLoopChange,
      closeOpenLoop,
      reopenOpenLoop,
      isUnchangedSinceClose,
      closedInEvent,
      listOpenLoops,
      everyOpenLoop,
      openLoopsAmong,
    } = yield* makeOpenLoopStore(ownerId);
    const { update } = yield* makeNoteUpdates(ownerId);
    const { isUnchangedSinceEdit, restoreIfUnchanged } =
      yield* makeNoteRestores(ownerId);
    const { replace, isUnchangedSinceReplace, restoreReplacedIfUnchanged } =
      yield* makeNoteReplacements(ownerId);
    const { captureStateOf, isUnchangedSinceCapture, removeIfUnchanged } =
      yield* makeNoteRemovals(ownerId);

    const journalCapture = (eventId: string, noteId: string) =>
      Effect.gen(function* journalCaptureEffect() {
        const entries = yield* journal.readForEvent(eventId);
        const alreadyJournaled = entries.some(
          (entry) =>
            entry.record._tag === "NoteCaptured" &&
            entry.record.noteId === noteId
        );
        if (!alreadyJournaled) {
          yield* journal.append({ _tag: "NoteCaptured", eventId, noteId });
        }
      });

    const writeNote = (
      { text, url, source, linkedNoteIds, openLoop }: CaptureRequest,
      textHash: string
    ) =>
      Effect.gen(function* writeNoteEffect() {
        const now = new Date().toISOString();
        const [inserted] = yield* database
          .insert(notes)
          .values({
            noteId: crypto.randomUUID(),
            ownerId,
            text,
            url: url ?? null,
            sourceEventId: source.eventId,
            sourceChannel: source.channel,
            sourceConversationId: source.conversationId,
            sourceChannelMessageId: source.channelMessageId,
            sourceForwardOrigin: source.forwardOrigin ?? null,
            trustLevel: source.trustLevel,
            textHash,
            capturedAt: now,
            lastCheckedAt: now,
            ...columnsOfOpenLoop(
              openLoop === undefined ? undefined : openOpenLoopOf(openLoop)
            ),
          })
          .onConflictDoNothing({
            target: [notes.sourceEventId, notes.textHash],
          })
          .returning();
        const [row] =
          inserted === undefined
            ? yield* database
                .select()
                .from(notes)
                .where(
                  and(
                    eq(notes.sourceEventId, source.eventId),
                    eq(notes.textHash, textHash)
                  )
                )
            : [inserted];
        if (row === undefined) {
          return yield* Effect.die("The Note is neither written nor found");
        }
        yield* journalCapture(source.eventId, row.noteId);
        if (inserted !== undefined) {
          yield* addLinks(row.noteId, uniqueNoteIds(linkedNoteIds));
          if (openLoop !== undefined) {
            yield* journalOpenLoopChange(source.eventId, row.noteId, {
              openLoop: openOpenLoopOf(openLoop),
              record: "OpenLoopOpened",
            });
          }
        }
        return {
          note: toNote(row),
          alreadyKept: inserted === undefined,
          linkedNoteIds: yield* linkedNoteIdsOf(row.noteId),
        } satisfies Capture;
      });

    const capture = (request: CaptureRequest) =>
      hashOfNoteText(request.text).pipe(
        Effect.flatMap((textHash) =>
          database.transaction(() =>
            requireOwnNotes(uniqueNoteIds(request.linkedNoteIds)).pipe(
              Effect.andThen(writeNote(request, textHash))
            )
          )
        )
      );

    const listLinked = Effect.fnUntraced(function* listLinked(
      noteId: string,
      offset: number
    ) {
      yield* requireOwnNotes([noteId]);
      return yield* linkedNotesOf(noteId, offset);
    });

    const byIds = Effect.fnUntraced(function* byIds(
      noteIds: readonly string[]
    ) {
      if (noteIds.length === 0) {
        return [];
      }
      const rows = yield* recalledRowsOf(noteIds);
      return noteIds.flatMap((noteId) => {
        const row = rows.find((candidate) => candidate.noteId === noteId);
        return row === undefined ? [] : [toNote(row)];
      });
    });

    const rankedNoteIds = (match: string, limit: number, condition?: SQL) =>
      database
        .select({ noteId: notesFts.noteId })
        .from(notesFts)
        .where(
          and(
            matchesQuery(match),
            inArray(notesFts.noteId, recalledNoteIds(condition))
          )
        )
        .orderBy(bestMatchFirst)
        .limit(limit)
        .pipe(Effect.map((rows) => rows.map(({ noteId }) => noteId)));

    const similarTo = Effect.fnUntraced(function* similarTo(
      { noteId, text, trustLevel }: Note,
      limit: number
    ) {
      const match = anyWordMatchOf(text);
      return match === undefined
        ? []
        : yield* byIds(
            yield* rankedNoteIds(
              match,
              limit,
              and(ne(notes.noteId, noteId), eq(notes.trustLevel, trustLevel))
            )
          );
    });

    const changedAfter = ({
      trustLevel,
      after,
      through,
      limit,
    }: ChangedNotesRequest) =>
      recalledRows(
        and(
          eq(notes.trustLevel, trustLevel),
          after === undefined ? undefined : isAfterPosition(after),
          through === undefined ? undefined : isUpToPosition(through)
        )
      )
        .orderBy(asc(notes.lastCheckedAt), asc(notes.noteId))
        .limit(limit)
        .pipe(Effect.map((rows) => rows.map(toNote)));

    const recalledFor = Effect.fnUntraced(function* recalledFor(
      matches: MatchesBestFirst,
      limit: number
    ) {
      const recalled = yield* bestMatchesUpTo(
        matches,
        limit,
        (match, count, found: readonly Note[]) =>
          rankedNoteIds(match, count, otherNotesWithNoLowerTrust(found)).pipe(
            Effect.flatMap(byIds)
          )
      );
      return yield* Effect.all(
        recalled.map((note) =>
          linkedNotesOf(note.noteId, 0).pipe(
            Effect.map((linked) => ({ ...note, ...linked }))
          )
        )
      );
    });

    const search = ({ query, limit }: SearchRequest) =>
      recalledFor(exactMatchesOf(query), limit);

    const searchWordForms = ({ query, limit }: SearchRequest) =>
      recalledFor(wordFormMatchesOf(query), limit);

    const list = recalledRows()
      .orderBy(asc(notes.capturedAt), asc(notes.noteId))
      .pipe(
        Effect.flatMap((rows) =>
          Effect.all(
            rows.map((row) =>
              linkedNoteIdsOf(row.noteId).pipe(
                Effect.map((linkedNoteIds): ListedNote => ({
                  ...toNote(row),
                  linkedNoteIds,
                }))
              )
            )
          )
        )
      );

    const all = recalledRows()
      .orderBy(asc(notes.capturedAt), asc(notes.noteId))
      .pipe(Effect.map((rows) => rows.map(toNote)));

    const capturedFrom = (sourceEventId: string) =>
      recalledRows(eq(notes.sourceEventId, sourceEventId))
        .orderBy(asc(notes.capturedAt), asc(notes.noteId))
        .pipe(Effect.map((rows) => rows.map(toNote)));

    const texts = recalledRows().pipe(
      Effect.map((rows) => rows.map(({ noteId, text }) => ({ noteId, text })))
    );

    return {
      capture,
      update,
      isUnchangedSinceEdit,
      restoreIfUnchanged,
      captureStateOf,
      isUnchangedSinceCapture,
      removeIfUnchanged,
      replace,
      isUnchangedSinceReplace,
      restoreReplacedIfUnchanged,
      byIds,
      capturedFrom,
      texts,
      closeOpenLoop,
      reopenOpenLoop,
      isUnchangedSinceClose,
      closedInEvent,
      listOpenLoops,
      everyOpenLoop,
      openLoopsAmong,
      search,
      searchWordForms,
      similarTo,
      changedAfter,
      listLinked,
      list,
      all,
    };
  });

export class Notes extends Context.Service<
  Notes,
  Effect.Success<ReturnType<typeof makeNotes>>
>()("Notes") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(Notes, makeNotes(ownerId));
}
