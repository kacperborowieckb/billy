import { Effect, Option } from "effect";

import type { UndoOffer } from "../channels/undo-offer.ts";
import { ChangeUndos } from "./change-undos.ts";
import type { Receipt, ReceiptItem } from "./receipt.ts";

const isUndoableCase = ({ case: itemCase }: ReceiptItem) =>
  itemCase === "done" || itemCase === "saved";

export const undoOffersOf = Effect.fnUntraced(function* undoOffersOf(
  eventId: string,
  receipt: Option.Option<Receipt>
) {
  if (Option.isNone(receipt)) {
    return [];
  }
  const shownLines = new Set(receipt.value.ownerLines.split("\n"));
  const shown = receipt.value.items.filter(
    (item) => isUndoableCase(item) && shownLines.has(item.ownerLine)
  );
  const undos = yield* ChangeUndos;
  const itemIds = yield* undos.openItemsOfCalls(
    eventId,
    shown.flatMap(({ callId }) => (callId === undefined ? [] : [callId]))
  );
  const offers = new Map<string, UndoOffer>();
  for (const { callId, ownerLine } of shown) {
    const receiptItemId =
      callId === undefined ? undefined : itemIds.get(callId);
    if (receiptItemId !== undefined) {
      offers.set(receiptItemId, {
        receiptItemId,
        lines: [...(offers.get(receiptItemId)?.lines ?? []), ownerLine],
      });
    }
  }
  return [...offers.values()];
});
