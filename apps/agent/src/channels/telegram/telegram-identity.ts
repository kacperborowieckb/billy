import { Option } from "effect";

import { channelIdentityOf } from "../../directory/channel-identity.ts";
import type { ChannelIdentity } from "../../directory/channel-identity.ts";
import { telegramChannelName } from "./telegram-channel.ts";

export const telegramIdentity = (telegramUserId: number): ChannelIdentity =>
  channelIdentityOf(telegramChannelName, String(telegramUserId));

const telegramIdentityPrefix = `${telegramChannelName}:`;

export const privateChatOf = (
  identity: ChannelIdentity
): Option.Option<string> =>
  identity.startsWith(telegramIdentityPrefix)
    ? Option.some(identity.slice(telegramIdentityPrefix.length))
    : Option.none();
