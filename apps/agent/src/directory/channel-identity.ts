import { Schema } from "effect";

import { channelIdentityPattern } from "../channels/channel-name.ts";
import type { ChannelName } from "../channels/channel-name.ts";

export const ChannelIdentitySchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(channelIdentityPattern)),
  Schema.brand("ChannelIdentity")
);

export type ChannelIdentity = typeof ChannelIdentitySchema.Type;

export const channelIdentityOf = (
  channel: ChannelName,
  channelUserId: string
): ChannelIdentity => ChannelIdentitySchema.make(`${channel}:${channelUserId}`);
