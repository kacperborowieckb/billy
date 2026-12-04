import { Effect, Option } from "effect";

import {
  defaultPrimaryChannel,
  defaultPrimaryChannelAmong,
} from "../channels/channel-name.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import { Channel } from "../channels/channel.ts";
import { Channels } from "../channels/channels.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { newestMessageChannel } from "./newest-message-channel.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";

export const inChannel =
  (channel: ChannelName) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provide(newestMessageChannel),
      Effect.provideServiceEffect(
        Channel,
        Channels.pipe(Effect.map((channels) => channels.adapterOf(channel)))
      )
    );

const primaryChannel = Effect.gen(function* primaryChannelEffect() {
  const chosen = yield* (yield* OwnerPreferences).chosenPrimaryChannel;
  if (Option.isSome(chosen)) {
    return chosen.value;
  }
  const conversations = yield* OwnerChannelConversation;
  return yield* conversations.channelsWithConversation.pipe(
    Effect.map(defaultPrimaryChannelAmong),
    Effect.catchCause((cause) =>
      Effect.logError(
        "The Channel conversations were not read, so the Primary Channel is the default",
        cause
      ).pipe(Effect.as(defaultPrimaryChannel))
    )
  );
});

export const inPrimaryChannel = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  primaryChannel.pipe(
    Effect.flatMap((channel) => effect.pipe(inChannel(channel)))
  );
