import { Context, Effect, Layer } from "effect";

import { transcriptSinks } from "../display-transcript/transcript-sinks.ts";
import type { TranscriptSinks } from "../display-transcript/transcript-sinks.ts";
import type { ChannelName } from "./channel-name.ts";
import type { Channel } from "./channel.ts";

export type ChannelAdapters = Readonly<Record<ChannelName, Channel["Service"]>>;

export type ChannelAdapterBuilders = Readonly<
  Record<ChannelName, (sinks: TranscriptSinks) => Channel["Service"]>
>;

export class Channels extends Context.Service<
  Channels,
  { readonly adapterOf: (channel: ChannelName) => Channel["Service"] }
>()("Channels") {
  static readonly layer = (builders: ChannelAdapterBuilders) =>
    Layer.effect(
      Channels,
      Effect.map(transcriptSinks, (sinks) => {
        const adapters: ChannelAdapters = {
          telegram: builders.telegram(sinks),
          app: builders.app(sinks),
        };
        return { adapterOf: (channel: ChannelName) => adapters[channel] };
      })
    );
}
