import type { ChannelChat } from "../channel-chats.ts";

export const telegramChat: ChannelChat = {
  store: "telegram-chat",
  keepReason:
    "The messages in the Telegram chat stay. The bot cannot delete old messages for sure, and the Owner can delete them in Telegram",
  forgetStaysLine:
    "- The messages in your Telegram chat. I cannot delete old messages for sure. You can delete them in Telegram.",
};
