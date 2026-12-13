import { Effect } from "effect";

import { normalizeNoteText } from "../notes/note.ts";
import { ChangeUndos } from "../receipt/change-undos.ts";
import type { RecordedUndo } from "../receipt/change-undos.ts";
import type { UndoInverse } from "../receipt/undo-inverse.ts";
import type { MessageInReview } from "./memory-change-check.ts";
import { NightReviewStore } from "./night-review-store.ts";

interface UndoneFact {
  readonly text: string;
  readonly turnEventId: string;
}

const keptTextsOf = (inverse: UndoInverse): readonly string[] => {
  if (inverse._tag === "RemoveNote") {
    return inverse.after.trustLevel === "owner" ? [inverse.after.text] : [];
  }
  return inverse._tag === "RestoreProfileEntry" && inverse.change === "added"
    ? [inverse.entry.text]
    : [];
};

const undoneFactsOf = ({
  eventId,
  inverse,
}: RecordedUndo): readonly UndoneFact[] =>
  keptTextsOf(inverse).map((text) => ({ text, turnEventId: eventId }));

export const undoneFacts = Effect.gen(function* undoneFactsEffect() {
  const undos = yield* ChangeUndos;
  return (yield* undos.everyUndone).flatMap(undoneFactsOf);
});

export const isUndoneFact = Effect.fnUntraced(function* isUndoneFact(
  fact: string,
  { event, turnEventId }: MessageInReview
) {
  const store = yield* NightReviewStore;
  const wanted = normalizeNoteText(fact);
  const undoneInChatOrWithSameText = (yield* undoneFacts).some(
    (undone) =>
      undone.turnEventId === turnEventId ||
      normalizeNoteText(undone.text) === wanted
  );
  return (
    undoneInChatOrWithSameText ||
    (yield* store.undoneChanges("save")).some(
      ({ messageEventId }) => messageEventId === event.eventId
    )
  );
});
