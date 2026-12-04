import type { ServerFrame } from "@repo/contracts/device-socket";
import { Context, Layer } from "effect";
import type { Effect } from "effect";

export class DeviceSockets extends Context.Service<
  DeviceSockets,
  { readonly notify: (frame: ServerFrame) => Effect.Effect<void> }
>()("DeviceSockets") {
  static readonly layer = (notify: DeviceSockets["Service"]["notify"]) =>
    Layer.succeed(DeviceSockets, { notify });
}
