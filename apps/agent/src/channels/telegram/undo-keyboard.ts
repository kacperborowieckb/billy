import { jobIdParameter, openLiveViewPath } from "@repo/contracts/live-view";
import { Option } from "effect";

import { jobIdOfShowOfferId, undoButtonsOf } from "../undo-offer.ts";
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
  { receiptItemId, label }: ReturnType<typeof undoButtonsOf>[number]
): InlineKeyboardButton => {
  const watchedJobId = jobIdOfShowOfferId(receiptItemId);
  return Option.isSome(watchedJobId) && edgeUrl !== ""
    ? {
        text: label,
        web_app: {
          url: `${edgeUrl}${openLiveViewPath}?${jobIdParameter}=${watchedJobId.value}`,
        },
      }
    : { text: label, callback_data: undoCallbackData(receiptItemId) };
};

export const undoKeyboardOf = (
  { edgeUrl }: Pick<TelegramConfig, "edgeUrl">,
  offers: readonly ShownUndoOffer[]
): InlineKeyboard =>
  undoButtonsOf(offers).map((button) => [buttonOf(edgeUrl, button)]);
