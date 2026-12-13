import { Effect, Option } from "effect";

import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import { noteSourceOfEvent, normalizeNoteText } from "../notes/note.ts";
import { Notes } from "../notes/notes.ts";
import { Profile } from "../profile/profile.ts";
import { Redactor } from "../tracing/redactor.ts";
import type { MadeChange, MemoryInReview } from "./memory-change-check.ts";
import type { SaveFact } from "./save-fact-change.ts";
import { isUndoneFact } from "./undone-facts.ts";

const isAlreadyKept = Effect.fnUntraced(function* isAlreadyKept(fact: string) {
  const notes = yield* Notes;
  const profile = yield* Profile;
  const wanted = normalizeNoteText(fact);
  return [...(yield* notes.texts), ...(yield* profile.read)].some(
    ({ text }) => normalizeNoteText(text) === wanted
  );
});

export const saveFact = Effect.fnUntraced(function* saveFact(
  { messages }: MemoryInReview,
  change: SaveFact
) {
  const notes = yield* Notes;
  const redactor = yield* Redactor;
  const fact = change.fact.trim();
  const message = messages.get(change.message);
  if (
    message === undefined ||
    fact === "" ||
    holdsOperatorSecret(redactor, fact) ||
    (yield* isAlreadyKept(fact)) ||
    (yield* isUndoneFact(fact, message))
  ) {
    return Option.none<MadeChange>();
  }
  const { note, alreadyKept } = yield* notes.capture({
    text: fact,
    source: {
      ...noteSourceOfEvent(message.event),
      eventId: message.turnEventId,
    },
  });
  return alreadyKept
    ? Option.none<MadeChange>()
    : Option.some<MadeChange>({
        noteIds: [note.noteId],
        messageEventId: message.event.eventId,
        inverse: {
          _tag: "RemoveNote",
          ...(yield* notes.captureStateOf(note)),
        },
      });
});
