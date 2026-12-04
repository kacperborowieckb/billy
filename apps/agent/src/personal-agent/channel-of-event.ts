import { Effect } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import { Channel } from "../channels/channel.ts";
import { Channels } from "../channels/channels.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { newestMessageChannel } from "./newest-message-channel.ts";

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

export const inPrimaryChannel = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  OwnerPreferences.pipe(
    Effect.flatMap((preferences) => preferences.primaryChannel),
    Effect.flatMap((channel) => effect.pipe(inChannel(channel)))
  );
