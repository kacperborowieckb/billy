import { DateTime, Effect, Option } from "effect";

import { forgottenText } from "../forget/forget-stub.ts";
import { answeringTurnEventIdOf, Journal } from "../journal/journal.ts";
import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import { Notes } from "../notes/notes.ts";
import type { Note } from "../notes/notes.ts";
import {
  defaultSearchLimit,
  maxSearchLimit,
} from "../notes/search-notes-tool.ts";
import { Conversation } from "../personal-agent/conversation.ts";
import { trustLevelOfEvent } from "../personal-agent/event-trust.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import type { OwnerMessageEvent } from "../personal-agent/inbox.ts";
import { Profile } from "../profile/profile.ts";
import { localTimeOf } from "../time/local-time.ts";
import { Redactor } from "../tracing/redactor.ts";
import { closableOpenLoops } from "./close-loop.ts";
import type {
  MemoryInReview,
  MessageInReview,
  NoteComparison,
} from "./memory-change-check.ts";
import type { MemoryCursor } from "./memory-cursor.ts";
import type {
  MemoryReviewRequest,
  ReviewedMessage,
  ReviewedNote,
} from "./memory-review-request.ts";
import { nextNoteComparisons } from "./note-comparisons.ts";
import type { ComparedNote, NoteRange } from "./note-comparisons.ts";
import { undoneFacts } from "./undone-facts.ts";

export interface MessageRange {
  readonly after: number;
  readonly through: number | undefined;
}

export interface MemoryInput {
  readonly request: MemoryReviewRequest;
  readonly memory: MemoryInReview;
  readonly inputs: number;
  readonly end: MemoryCursor;
}

interface InputLimits {
  readonly range: MessageRange;
  readonly noteRange: NoteRange;
  readonly timeZone: DateTime.TimeZone;
  readonly tokenLimit: number;
}

const newMessages = Effect.fnUntraced(function* newMessages({
  after,
  through,
}: MessageRange) {
  const inbox = yield* Inbox;
  const ownWords = yield* inbox.settledOwnWordsAfter(after);
  const inRange = ownWords.filter(
    ({ sequence }) => through === undefined || sequence <= through
  );
  return (yield* inbox.ownerMessagesWithIds(
    inRange.map(({ eventId }) => eventId)
  )).filter((event) => trustLevelOfEvent(event) === "owner");
});

const inReview = Effect.fnUntraced(function* inReview(
  event: OwnerMessageEvent
) {
  const journal = yield* Journal;
  const entries = yield* journal.readForEvent(event.eventId);
  return {
    event,
    turnEventId: answeringTurnEventIdOf(entries) ?? event.eventId,
  } satisfies MessageInReview;
});

const ownerReplyBefore = Effect.fnUntraced(function* ownerReplyBefore(
  turnEventId: string
) {
  const conversation = yield* Conversation;
  return (yield* conversation.textBeforeTurn(turnEventId)).pipe(
    Option.filter(
      ({ text, trustLevel }) => trustLevel === "owner" && text !== forgottenText
    ),
    Option.map(({ text }) => text)
  );
});

const isOwnerNote = ({ trustLevel }: Note) => trustLevel === "owner";

const ownerNotesAbout = Effect.fnUntraced(function* ownerNotesAbout({
  event,
  turnEventId,
}: MessageInReview) {
  const notes = yield* Notes;
  const captured = yield* notes.capturedFrom(turnEventId);
  const similar = yield* notes.search({
    query: event.text,
    limit: maxSearchLimit,
  });
  return [
    ...captured.filter(isOwnerNote),
    ...similar.filter(isOwnerNote).slice(0, defaultSearchLimit),
  ];
});

const profileFacts = Effect.gen(function* profileFactsEffect() {
  const profile = yield* Profile;
  return new Map(
    (yield* profile.read)
      .filter(({ kind }) => kind === "fact")
      .map((fact, index) => [`p${index + 1}`, fact] as const)
  );
});

const noteIdsInRequest = (notes: readonly Note[]) =>
  new Map(notes.map((note, index) => [`n${index + 1}`, note] as const));

const comparisonsInRequest = (
  compared: readonly ComparedNote[],
  notes: ReadonlyMap<string, Note>
): readonly NoteComparison[] => {
  const requestIds = new Map(
    [...notes].map(([id, { noteId }]) => [noteId, id])
  );
  const requestIdsOf = (wanted: readonly Note[]) =>
    wanted.flatMap(({ noteId }) => requestIds.get(noteId) ?? []);
  return compared.flatMap(({ note, similar }) =>
    requestIdsOf([note]).map((id) => ({
      note: id,
      similarNotes: requestIdsOf(similar),
    }))
  );
};

const reviewedNoteOf = (
  { text, url, capturedAt, lastCheckedAt }: Note,
  timeZone: DateTime.TimeZone,
  redact: (text: string) => string
): Omit<ReviewedNote, "id"> => ({
  text: redact(text),
  ...(url === undefined ? {} : { url: redact(url) }),
  keptAt: localTimeOf(DateTime.makeUnsafe(capturedAt), timeZone),
  ...(lastCheckedAt === capturedAt
    ? {}
    : { changedAt: localTimeOf(DateTime.makeUnsafe(lastCheckedAt), timeZone) }),
});

export const memoryInputOf = Effect.fnUntraced(function* memoryInputOf({
  range,
  noteRange,
  timeZone,
  tokenLimit,
}: InputLimits) {
  const { redact } = yield* Redactor;
  const messages = new Map<string, MessageInReview>();
  const ownerMessages: ReviewedMessage[] = [];
  const notes = new Map<string, Note>();
  const turnsRead = new Set<string>();
  const factsById = yield* profileFacts;
  const openLoops = new Map(
    (yield* closableOpenLoops).map(
      (note, index) => [`o${index + 1}`, note] as const
    )
  );
  let lastMessage = range.after;
  let tokens = estimatedTokensOf(
    [...openLoops.values()].map(({ text }) => text).join("\n")
  );
  for (const event of yield* newMessages(range)) {
    const reviewed = yield* inReview(event);
    const earlierReply = turnsRead.has(reviewed.turnEventId)
      ? Option.none<string>()
      : yield* ownerReplyBefore(reviewed.turnEventId);
    const newNotes = (yield* ownerNotesAbout(reviewed)).filter(
      ({ noteId }) => !notes.has(noteId)
    );
    tokens += estimatedTokensOf(
      [
        event.text,
        ...Option.toArray(earlierReply),
        ...newNotes.map(({ text }) => text),
      ].join("\n")
    );
    if (tokens > tokenLimit && ownerMessages.length > 0) {
      break;
    }
    turnsRead.add(reviewed.turnEventId);
    for (const note of newNotes) {
      notes.set(note.noteId, note);
    }
    const id = `m${ownerMessages.length + 1}`;
    messages.set(id, reviewed);
    ownerMessages.push({
      id,
      sentAt: localTimeOf(DateTime.makeUnsafe(event.sentAt), timeZone),
      text: redact(event.text),
      ...(Option.isSome(earlierReply)
        ? { earlierReply: redact(earlierReply.value) }
        : {}),
    });
    lastMessage = event.sequence;
  }
  const { compared, end } = yield* nextNoteComparisons({
    range: noteRange,
    tokensLeft: tokenLimit - tokens,
    alreadyRead: new Set(notes.keys()),
  });
  for (const note of compared.flatMap((entry) => [
    entry.note,
    ...entry.similar,
  ])) {
    notes.set(note.noteId, note);
  }
  const notesInReview = noteIdsInRequest([...notes.values()]);
  const noteComparisons = comparisonsInRequest(compared, notesInReview);
  return {
    request: {
      ownerMessages,
      notes: [...notesInReview].map(([id, note]) => ({
        id,
        ...reviewedNoteOf(note, timeZone, redact),
      })),
      noteComparisons,
      openLoops: [...openLoops].map(([id, { text, openLoop }]) => ({
        id,
        text: redact(text),
        kind: redact(openLoop?.kind ?? ""),
        ...(openLoop?.dueAt === undefined
          ? {}
          : { due: localTimeOf(openLoop.dueAt, timeZone) }),
      })),
      profileFacts: [...factsById].map(([id, { text }]) => ({
        id,
        text: redact(text),
      })),
      undoneFacts: (yield* undoneFacts)
        .slice(0, maxSearchLimit)
        .map(({ text }) => redact(text)),
    },
    memory: {
      messages,
      notes: notesInReview,
      noteComparisons,
      openLoops,
      profileFacts: factsById,
    },
    inputs: ownerMessages.length + compared.length,
    end: {
      messages: lastMessage,
      ...(end === undefined ? {} : { notes: end }),
    },
  } satisfies MemoryInput;
});
