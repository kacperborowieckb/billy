import { eq, inArray, max, sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents, notes } from "../personal-agent/storage-schema.ts";
import { receiptUndos } from "../receipt/receipt-undo-schema.ts";
import { memoryCursorOf } from "./memory-cursor.ts";
import type { MemoryCursor } from "./memory-cursor.ts";
import {
  nightReviewChanges,
  nightReviewStepStates,
} from "./night-review-schema.ts";

const withoutForgottenNote = Effect.fnUntraced(function* withoutForgottenNote({
  notes: position,
}: MemoryCursor) {
  if (position === undefined) {
    return {};
  }
  const { database } = yield* AgentStorage;
  const kept = yield* database
    .select({ noteId: notes.noteId })
    .from(notes)
    .where(eq(notes.noteId, position.noteId));
  return {
    notes: {
      ...position,
      noteId: kept.length > 0 ? position.noteId : "",
    },
  };
});

export const settleNightReviewAfterForget = Effect.fnUntraced(
  function* settleNightReviewAfterForget() {
    const { database } = yield* AgentStorage;
    const [newest] = yield* database
      .select({ sequence: max(inboxEvents.sequence) })
      .from(inboxEvents);
    const [memory] = yield* database
      .select({ cursor: nightReviewStepStates.cursor })
      .from(nightReviewStepStates)
      .where(eq(nightReviewStepStates.step, "memory"));
    const cursor: MemoryCursor = {
      ...(memory === undefined
        ? {}
        : yield* withoutForgottenNote(memoryCursorOf(memory.cursor))),
      messages: newest?.sequence ?? 0,
    };
    yield* database
      .update(nightReviewStepStates)
      .set({ failedNights: 0, failedInputEnd: null });
    yield* database
      .update(nightReviewStepStates)
      .set({
        cursor: sql`json_set(${nightReviewStepStates.cursor}, '$.messages', ${cursor.messages})`,
      })
      .where(eq(nightReviewStepStates.step, "goals"));
    yield* database
      .update(nightReviewStepStates)
      .set({ cursor })
      .where(eq(nightReviewStepStates.step, "memory"));
  }
);

export const deleteUndoneSavesOnForget = Effect.fnUntraced(
  function* deleteUndoneSavesOnForget() {
    const { database } = yield* AgentStorage;
    const undoneSaves = sql`SELECT ${nightReviewChanges.changeId} FROM ${nightReviewChanges} JOIN ${receiptUndos} ON ${receiptUndos.eventId} = ${nightReviewChanges.changeId} WHERE ${nightReviewChanges.kind} = 'save' AND ${receiptUndos.undoneAt} IS NOT NULL`;
    const deleted = yield* database
      .delete(nightReviewChanges)
      .where(sql`${nightReviewChanges.changeId} IN (${undoneSaves})`)
      .returning({ changeId: nightReviewChanges.changeId });
    yield* database.delete(receiptUndos).where(
      inArray(
        receiptUndos.eventId,
        deleted.map(({ changeId }) => changeId)
      )
    );
  }
);
