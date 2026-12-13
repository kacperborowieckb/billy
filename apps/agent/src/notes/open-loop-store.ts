import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { Effect, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { notes } from "../personal-agent/storage-schema.ts";
import { NoOpenLoop } from "./no-open-loop.ts";
import { makeNoteReads } from "./note-reads.ts";
import { toNote } from "./note-row.ts";
import { makeNoteRows } from "./note-rows.ts";
import type { Note } from "./notes.ts";
import type { OpenLoopChange } from "./open-loop-change.ts";
import { dueAtOfOpenLoop, isSameOpenLoop } from "./open-loop.ts";
import type {
  OpenLoopClosed,
  OpenLoopClosedReason,
  OpenLoopOpen,
} from "./open-loop.ts";

export interface CloseOpenLoopRequest {
  readonly noteId: string;
  readonly eventId: string;
  readonly reason: OpenLoopClosedReason;
}

export interface ReopenOpenLoopRequest {
  readonly noteId: string;
  readonly eventId: string;
  readonly closed: OpenLoopClosed;
  readonly closedCheckedAt: string;
  readonly earlier: OpenLoopOpen;
}

export type ClosedOpenLoopCheck = Pick<
  ReopenOpenLoopRequest,
  "noteId" | "closed" | "closedCheckedAt"
>;

export type OpenLoopReopen =
  | { readonly _tag: "Reopened"; readonly note: Note }
  | { readonly _tag: "ChangedSince" };

export interface OpenLoopClose {
  readonly note: Note;
  readonly alreadyClosed: boolean;
  readonly openedAs: OpenLoopOpen | undefined;
}

export interface OpenLoopPageRequest {
  readonly offset: number;
  readonly limit: number;
}

export interface OpenLoopPage {
  readonly notes: readonly Note[];
  readonly openLoopCount: number;
}

const isOpenLoopOpen = eq(notes.openLoopState, "open");

const dueFirst = [
  asc(isNull(notes.openLoopDueAt)),
  asc(notes.openLoopDueAt),
  asc(notes.capturedAt),
  asc(notes.noteId),
];

export const makeOpenLoopStore = Effect.fnUntraced(function* makeOpenLoopStore(
  ownerId: OwnerId
) {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;
  const { ownNote, changeNote } = yield* makeNoteRows(ownerId);
  const { recalledRows, recalledRowsOf, countRecalled, storedRowOf } =
    yield* makeNoteReads(ownerId);

  const journalOpenLoopChange = (
    eventId: string,
    noteId: string,
    { openLoop, record }: OpenLoopChange
  ) =>
    journal.append({
      _tag: record,
      eventId,
      noteId,
      kind: openLoop.kind,
      dueAt: dueAtOfOpenLoop(openLoop),
    });

  const closedInEvent = (
    { openLoop }: Note,
    { eventId, noteId, reason }: CloseOpenLoopRequest
  ) =>
    openLoop?._tag === "Closed" && openLoop.reason === reason
      ? journal
          .readForEvent(eventId)
          .pipe(
            Effect.map((entries) =>
              entries.some(
                (entry) =>
                  entry.record._tag === "OpenLoopClosed" &&
                  entry.record.noteId === noteId
              )
            )
          )
      : Effect.succeed(false);

  const writeClose = Effect.fnUntraced(function* writeClose(
    request: CloseOpenLoopRequest
  ) {
    const { noteId, eventId, reason } = request;
    const current = yield* ownNote(noteId);
    const { openLoop } = current;
    if (yield* closedInEvent(current, request)) {
      return {
        note: current,
        alreadyClosed: true,
        openedAs: undefined,
      } satisfies OpenLoopClose;
    }
    if (openLoop?._tag !== "Open") {
      return yield* new NoOpenLoop({ noteId });
    }
    const note = yield* changeNote(noteId, {
      openLoop: { ...openLoop, _tag: "Closed", reason },
    });
    yield* journal.append({
      _tag: "OpenLoopClosed",
      eventId,
      noteId,
      reason,
    });
    return {
      note,
      alreadyClosed: false,
      openedAs: openLoop,
    } satisfies OpenLoopClose;
  });

  const isUnchangedSinceClose = Effect.fnUntraced(
    function* isUnchangedSinceClose({
      noteId,
      closed,
      closedCheckedAt,
    }: ClosedOpenLoopCheck) {
      const [row] = yield* recalledRowsOf([noteId]);
      if (row === undefined) {
        return false;
      }
      const current = toNote(row);
      return (
        current.openLoop !== undefined &&
        isSameOpenLoop(current.openLoop, closed) &&
        current.lastCheckedAt === closedCheckedAt
      );
    }
  );

  const writeReopen = Effect.fnUntraced(function* writeReopen(
    request: ReopenOpenLoopRequest
  ) {
    const { noteId, eventId, earlier } = request;
    if (!(yield* isUnchangedSinceClose(request))) {
      return { _tag: "ChangedSince" } satisfies OpenLoopReopen;
    }
    const note = yield* changeNote(noteId, { openLoop: earlier });
    yield* journalOpenLoopChange(eventId, noteId, {
      openLoop: earlier,
      record: "OpenLoopOpened",
    });
    return { _tag: "Reopened", note } satisfies OpenLoopReopen;
  });

  const reopenOpenLoop = (request: ReopenOpenLoopRequest) =>
    database.transaction(() => writeReopen(request));

  const closeOpenLoop = (request: CloseOpenLoopRequest) =>
    database.transaction(() => writeClose(request));

  const listOpenLoops = ({ offset, limit }: OpenLoopPageRequest) =>
    Effect.all({
      rows: recalledRows(isOpenLoopOpen)
        .orderBy(...dueFirst)
        .limit(limit)
        .offset(offset),
      openLoopCount: countRecalled(isOpenLoopOpen),
    }).pipe(
      Effect.map(({ rows, openLoopCount }): OpenLoopPage => ({
        notes: rows.map(toNote),
        openLoopCount,
      }))
    );

  const everyOpenLoop = recalledRows(isOpenLoopOpen)
    .orderBy(...dueFirst)
    .pipe(Effect.map((rows) => rows.map(toNote)));

  const closedOpenLoopText = (noteId: string) =>
    storedRowOf(noteId).pipe(
      Effect.map((row) =>
        row?.openLoopState === "closed"
          ? Option.some(row.text)
          : Option.none<string>()
      )
    );

  const openLoopsAmong = (noteIds: readonly string[]) =>
    noteIds.length === 0
      ? Effect.succeed<readonly Note[]>([])
      : recalledRows(and(isOpenLoopOpen, inArray(notes.noteId, [...noteIds])))
          .orderBy(...dueFirst)
          .pipe(Effect.map((rows) => rows.map(toNote)));

  return {
    journalOpenLoopChange,
    closedInEvent,
    closeOpenLoop,
    reopenOpenLoop,
    isUnchangedSinceClose,
    listOpenLoops,
    everyOpenLoop,
    closedOpenLoopText,
    openLoopsAmong,
  };
});
