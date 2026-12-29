import { jobIdParameter, openLiveViewPath } from "@repo/contracts/live-view";
import type { ShownUndoButton } from "@repo/contracts/transcript";

import { undoButtonsOf } from "../undo-offer.ts";
import type { ShownUndoOffer } from "../undo-offer.ts";
import type {
  InlineKeyboard,
  InlineKeyboardButton,
} from "./approval-keyboard.ts";
import type { TelegramConfig } from "./telegram-send.ts";

export const undoCallbackData = (receiptItemId: string) =>
  `undo:${receiptItemId}`;

const undoPattern =
  /^undo:(?<id>[uo]\d{1,15}|g[\w-]{12}|[abcdhijkpqrswyz][\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|[xefn]watch-[\da-f]{32})$/u;

export const undoPressDataOf = (data: string) =>
  undoPattern.exec(data)?.groups?.["id"];

const buttonOf = (
  edgeUrl: string,
  { receiptItemId, label, watchedJobId }: ShownUndoButton
): InlineKeyboardButton =>
  watchedJobId !== undefined && edgeUrl !== ""
    ? {
        text: label,
        web_app: {
          url: `${edgeUrl}${openLiveViewPath}?${jobIdParameter}=${watchedJobId}`,
        },
      }
    : { text: label, callback_data: undoCallbackData(receiptItemId) };

export const undoKeyboardOf = (
  { edgeUrl }: Pick<TelegramConfig, "edgeUrl">,
  offers: readonly ShownUndoOffer[]
): InlineKeyboard =>
  undoButtonsOf(offers).map((button) => [buttonOf(edgeUrl, button)]);
