import { undoButtonsOf } from "../undo-offer.ts";
import type { ShownUndoOffer } from "../undo-offer.ts";
import type { InlineKeyboard } from "./approval-keyboard.ts";

export const undoCallbackData = (receiptItemId: string) =>
  `undo:${receiptItemId}`;

const undoPattern =
  /^undo:(?<id>[uo]\d{1,15}|g[\w-]{12}|[abcdhijkpqrswyz][\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|[xefn]watch-[\da-f]{32})$/u;

export const undoPressDataOf = (data: string) =>
  undoPattern.exec(data)?.groups?.["id"];

export const undoKeyboardOf = (
  offers: readonly ShownUndoOffer[]
): InlineKeyboard =>
  undoButtonsOf(offers).map(({ receiptItemId, label }) => [
    { text: label, callback_data: undoCallbackData(receiptItemId) },
  ]);
