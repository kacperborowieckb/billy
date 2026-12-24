import { Effect, Option } from "effect";

import { Outbox } from "../approval/outbox.ts";
import { queuedSendOfferIdOf } from "../channels/undo-offer.ts";
import type { UndoOffer } from "../channels/undo-offer.ts";
import { isShownWithButton } from "./message-with-changes.ts";
import { restOfLine } from "./queued-send-line.ts";
import type { Receipt } from "./receipt.ts";

export const undoOffersOf = Effect.fnUntraced(function* undoOffersOf(
  eventId: string,
  receipt: Option.Option<Receipt>
) {
  const queued = Option.match(receipt, {
    onNone: () => [],
    onSome: ({ items }) => items.filter(isShownWithButton),
  });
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
