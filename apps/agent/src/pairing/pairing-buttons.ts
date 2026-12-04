import { Context, Layer } from "effect";

import { makeButtonRequests } from "./button-requests.ts";
import type { ButtonRequests } from "./button-requests.ts";
import type { DevicesButtons } from "./devices-buttons.ts";
import { pairingButtonRequests } from "./pairing-schema.ts";

export class PairingButtons extends Context.Service<
  PairingButtons,
  ButtonRequests
>()("PairingButtons") {
  static readonly layer = Layer.effect(
    PairingButtons,
    makeButtonRequests(pairingButtonRequests)
  );
}

export interface OwnerProofButtonServices {
  readonly pairingButtons: PairingButtons["Service"];
  readonly devicesButtons: DevicesButtons["Service"];
}
