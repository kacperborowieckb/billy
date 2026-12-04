import { telegramChat } from "./telegram/telegram-chat.ts";

export interface ChannelChat {
  readonly store: string;
  readonly keepReason: string;
  readonly forgetStaysLine: string;
}

export const channelChats: readonly ChannelChat[] = [telegramChat];
