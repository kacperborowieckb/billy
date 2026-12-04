import { Context, Layer } from "effect";

import type { ChannelName } from "./channel-name.ts";
import type { Channel } from "./channel.ts";

export type ChannelAdapters = Readonly<Record<ChannelName, Channel["Service"]>>;

export class Channels extends Context.Service<
  Channels,
  { readonly adapterOf: (channel: ChannelName) => Channel["Service"] }
>()("Channels") {
  static readonly layer = (adapters: ChannelAdapters) =>
    Layer.succeed(Channels, { adapterOf: (channel) => adapters[channel] });
}
