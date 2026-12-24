import { openPagePath, pageIdParameter } from "@repo/contracts/billy-page";
import { Effect } from "effect";

import type { OutgoingPageCard } from "../channel.ts";
import { shownPageCardOf } from "../page-card.ts";
import type { InlineKeyboard } from "./approval-keyboard.ts";
import { sendPicture } from "./telegram-picture.ts";
import { failed, sendPart } from "./telegram-send.ts";
import type { TelegramConfig } from "./telegram-send.ts";

const openButtonLabel = "Open";

const openKeyboardOf = (
  { edgeUrl }: TelegramConfig,
  { pageId }: OutgoingPageCard
): InlineKeyboard => [
  [
    {
      text: openButtonLabel,
      web_app: {
        url: `${edgeUrl}${openPagePath}?${pageIdParameter}=${pageId}`,
      },
    },
  ],
];

export const sendPageCard =
  (config: TelegramConfig) => (card: OutgoingPageCard) => {
    if (config.edgeUrl === "") {
      return Effect.succeed(failed("The Edge public URL is not configured"));
    }
    const keyboard = openKeyboardOf(config, card);
    const { text, picture } = shownPageCardOf(card);
    return picture === undefined
      ? sendPart(config, {
          conversationId: card.conversationId,
          text,
          keyboard,
        })
      : sendPicture(config, keyboard)(picture);
  };
