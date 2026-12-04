import type { ChannelName } from "../channel-name.ts";
import { telegramChannelName } from "./telegram-channel.ts";

export const hasTelegramConversation = (
  channelsWithConversation: ReadonlySet<ChannelName>
) => channelsWithConversation.has(telegramChannelName);
