import { Effect, Option } from "effect";

import { Outbox } from "../approval/outbox.ts";
import { queuedSendOfferIdOf } from "../channels/undo-offer.ts";
import type { UndoOffer } from "../channels/undo-offer.ts";
import { ChangeUndos } from "./change-undos.ts";
import { restOfLine } from "./queued-send-line.ts";
import type { Receipt, ReceiptItem } from "./receipt.ts";

const isUndoableCase = ({ case: itemCase }: ReceiptItem) =>
  itemCase === "done" || itemCase === "saved";

const shownItemsOf = (receipt: Receipt) => {
  const shownLines = new Set(receipt.ownerLines.split("\n"));
  return receipt.items.filter((item) => shownLines.has(item.ownerLine));
};

const changeUndoOffersOf = Effect.fnUntraced(function* changeUndoOffersOf(
  eventId: string,
  shown: readonly ReceiptItem[]
) {
  const undoable = shown.filter(isUndoableCase);
  const undos = yield* ChangeUndos;
  const itemIds = yield* undos.openItemsOfCalls(
    eventId,
    undoable.flatMap(({ callId }) => (callId === undefined ? [] : [callId]))
  );
  const offers = new Map<string, UndoOffer>();
  for (const { callId, ownerLine } of undoable) {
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

const queuedSendOffersOf = Effect.fnUntraced(function* queuedSendOffersOf(
  eventId: string,
  shown: readonly ReceiptItem[]
) {
  const queued = shown.filter((item) => item.case === "queued");
  if (queued.length === 0) {
    return [];
  }
  const sends = yield* (yield* Outbox).queuedOfEvent(eventId);
  return queued.flatMap(({ callId, ownerLine }): readonly UndoOffer[] => {
    const send = callId === undefined ? undefined : sends.get(callId);
    return send === undefined
      ? []
      : [
          {
            receiptItemId: queuedSendOfferIdOf(send.sendId),
            lines: [ownerLine],
            buttonTarget: restOfLine(ownerLine),
          },
        ];
  });
});

export const undoOffersOf = Effect.fnUntraced(function* undoOffersOf(
  eventId: string,
  receipt: Option.Option<Receipt>
) {
  if (Option.isNone(receipt)) {
    return [];
  }
  const shown = shownItemsOf(receipt.value);
  return [
    ...(yield* queuedSendOffersOf(eventId, shown)),
    ...(yield* changeUndoOffersOf(eventId, shown)),
  ];
});
