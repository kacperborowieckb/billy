import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { UndoOffer } from "../channels/undo-offer.ts";
import { Notes } from "../notes/notes.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  nightReviewUndoCallId,
  receiptItemIdOf,
} from "../receipt/change-undos.ts";
import { receiptUndos } from "../receipt/receipt-undo-schema.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { nightReviewChanges } from "./night-review-schema.ts";

const closesWithUndo = Effect.fnUntraced(function* closesWithUndo(
  condition: ReturnType<typeof and>
) {
  const { database } = yield* AgentStorage;
  const notes = yield* Notes;
  const rows = yield* database
    .select({
      changeId: nightReviewChanges.changeId,
      noteIds: nightReviewChanges.noteIds,
      undoSequence: receiptUndos.sequence,
    })
    .from(nightReviewChanges)
    .innerJoin(
      receiptUndos,
      and(
        eq(receiptUndos.eventId, nightReviewChanges.changeId),
        eq(receiptUndos.toolCallId, nightReviewUndoCallId)
      )
    )
    .where(and(eq(nightReviewChanges.kind, "close"), condition))
    .orderBy(asc(receiptUndos.sequence));
  return yield* Effect.forEach(rows, ({ changeId, noteIds, undoSequence }) =>
    notes.closedOpenLoopText(noteIds[0] ?? "").pipe(
      Effect.map((closedText) => ({
        changeId,
        noteIds,
        itemId: receiptItemIdOf(undoSequence),
        closedText,
      }))
    )
  );
});

export const planClosesForBrief = Effect.fnUntraced(
  function* planClosesForBrief(briefEventId: string) {
    const { database } = yield* AgentStorage;
    const due = (yield* closesWithUndo(
      and(isNull(nightReviewChanges.shownAt), isNull(receiptUndos.undoneAt))
    )).filter(({ closedText }) => Option.isSome(closedText));
    yield* database
      .update(nightReviewChanges)
      .set({ briefEventId })
      .where(
        inArray(
          nightReviewChanges.changeId,
          due.map(({ changeId }) => changeId)
        )
      );
    return due.length;
  }
);

export const recordClosesShown = Effect.fnUntraced(function* recordClosesShown(
  briefEventId: string
) {
  const { database } = yield* AgentStorage;
  yield* database
    .update(nightReviewChanges)
    .set({ shownAt: DateTime.formatIso(yield* DateTime.now) })
    .where(
      and(
        eq(nightReviewChanges.briefEventId, briefEventId),
        isNull(nightReviewChanges.shownAt)
      )
    );
});

const closesOfBrief = (briefEventId: string) =>
  closesWithUndo(eq(nightReviewChanges.briefEventId, briefEventId));

export const briefClosesSection = (closeCount: number) =>
  closeCount === 0
    ? []
    : [
        `Code adds one line under this Brief. It names ${closeCount === 1 ? "one Open Loop" : `${closeCount} Open Loops`} that you closed at night, because the Owner said that it is done or dropped. Do not write about that yourself.`,
      ];

export interface BriefClosesLine {
  readonly line: string;
  readonly offers: readonly UndoOffer[];
}

export const briefClosesLineOf = Effect.fnUntraced(function* briefClosesLineOf(
  eventId: string
) {
  const closes = (yield* closesOfBrief(eventId)).flatMap(
    ({ itemId, closedText }) =>
      Option.match(closedText, {
        onNone: () => [],
        onSome: (text) => [{ itemId, title: targetTitle(text) }],
      })
  );
  if (closes.length === 0) {
    return Option.none<BriefClosesLine>();
  }
  const line = `Closed ${closes.length === 1 ? "Open Loop" : "Open Loops"}, because you said so: ${closes.map(({ title }) => title).join(", ")}`;
  return Option.some<BriefClosesLine>({
    line,
    offers: closes.map(({ itemId, title }) => ({
      receiptItemId: itemId,
      lines: [line],
      partOfLine: title,
      buttonTarget: title,
    })),
  });
});

export const briefClosesTextForModel = Effect.fnUntraced(
  function* briefClosesTextForModel(eventId: string) {
    const closes = yield* closesOfBrief(eventId);
    return closes.length === 0
      ? []
      : [
          `(Line that code added under this message. You closed at night, because the Owner said that it is done or dropped, the Open Loop of: ${closes.map(({ noteIds, itemId }) => `${noteIds.join(", ")} (undo item ${itemId})`).join(", ")}. The Owner can tap Undo.)`,
        ];
  }
);
