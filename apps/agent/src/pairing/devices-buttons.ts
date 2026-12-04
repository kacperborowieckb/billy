import { Context, Layer } from "effect";

import { makeButtonRequests } from "./button-requests.ts";
import type { ButtonRequests } from "./button-requests.ts";
import { devicesButtonRequests } from "./pairing-schema.ts";

export class DevicesButtons extends Context.Service<
  DevicesButtons,
  ButtonRequests
>()("DevicesButtons") {
  static readonly layer = Layer.effect(
    DevicesButtons,
    makeButtonRequests(devicesButtonRequests)
  );
}
