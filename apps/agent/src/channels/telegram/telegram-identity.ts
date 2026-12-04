import { channelIdentityOf } from "../../directory/channel-identity.ts";
import type { ChannelIdentity } from "../../directory/channel-identity.ts";
import { telegramChannelName } from "./telegram-channel.ts";

export const telegramIdentity = (telegramUserId: number): ChannelIdentity =>
  channelIdentityOf(telegramChannelName, String(telegramUserId));
