import { Effect, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { Notes } from "../notes/notes.ts";
import { reopenInverseOf } from "../notes/reopen-inverse.ts";
import { activeBriefScheduleId } from "../schedule/brief.ts";
import { Schedules } from "../schedule/schedules.ts";
import type { CloseLoop } from "./close-loop-change.ts";
import type { MadeChange, MemoryInReview } from "./memory-change-check.ts";
import { NightReviewStore } from "./night-review-store.ts";

const hasActiveBrief = Effect.gen(function* hasActiveBriefEffect() {
  return Option.isSome(
    yield* activeBriefScheduleId({
      schedules: yield* Schedules,
      journal: yield* Journal,
    })
  );
});

export const closableOpenLoops = Effect.gen(
  function* closableOpenLoopsEffect() {
    if (!(yield* hasActiveBrief)) {
      return [];
    }
    const notes = yield* Notes;
    const store = yield* NightReviewStore;
    const undoneNoteIds = new Set(
      (yield* store.undoneChanges("close")).flatMap(({ noteIds }) => noteIds)
    );
    return (yield* notes.everyOpenLoop).filter(
      ({ noteId, trustLevel }) =>
        trustLevel === "owner" && !undoneNoteIds.has(noteId)
    );
  }
);

export const closeLoop = Effect.fnUntraced(function* closeLoop(
  { messages, openLoops }: MemoryInReview,
  change: CloseLoop,
  runEventId: string
) {
  const notes = yield* Notes;
  const message = messages.get(change.message);
  const read = openLoops.get(change.openLoop);
  if (
    message === undefined ||
    read === undefined ||
    message.event.receivedAt <= read.lastCheckedAt ||
    !(yield* hasActiveBrief)
  ) {
    return Option.none<MadeChange>();
  }
  const [current] = yield* notes.byIds([read.noteId]);
  if (
    current?.openLoop?._tag !== "Open" ||
    current.lastCheckedAt !== read.lastCheckedAt
  ) {
    return Option.none<MadeChange>();
  }
  const inverse = reopenInverseOf([
    yield* notes.closeOpenLoop({
      noteId: read.noteId,
      eventId: runEventId,
      reason: change.reason,
    }),
  ]);
  return inverse === undefined
    ? Option.none<MadeChange>()
    : Option.some<MadeChange>({
        noteIds: [read.noteId],
        messageEventId: message.event.eventId,
        inverse,
      });
});
