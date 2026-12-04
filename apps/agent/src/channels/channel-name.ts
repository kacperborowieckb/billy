import { Schema } from "effect";

const channelUserIdPatterns = {
  telegram: String.raw`\d+`,
  app: String.raw`[A-Za-z0-9_-]{1,64}`,
} as const;

export type ChannelName = keyof typeof channelUserIdPatterns;

export const channelNames = Object.keys(channelUserIdPatterns) as [
  ChannelName,
  ...ChannelName[],
];

export const ChannelNameSchema = Schema.Literals(channelNames);

export const defaultPrimaryChannel: ChannelName = "telegram";

export const channelIdentityPattern = new RegExp(
  `^(?:${Object.entries(channelUserIdPatterns)
    .map(([channel, userId]) => `${channel}:${userId}`)
    .join("|")})$`,
  "u"
);
