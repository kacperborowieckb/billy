import {
  DeviceIdSchema,
  DeviceSecretSchema,
  pairingCodeAlphabet,
  pairingCodeLength,
  PairingCodeSchema,
} from "@repo/contracts/pairing";
import { Effect } from "effect";

import { base64UrlOf } from "../base64-url.ts";

const randomBytes = (length: number) =>
  crypto.getRandomValues(new Uint8Array(length));

const deviceIdBytes = 16;

const deviceSecretBytes = 32;

export const newDeviceCredential = Effect.sync(() => ({
  deviceId: DeviceIdSchema.make(base64UrlOf(randomBytes(deviceIdBytes))),
  deviceSecret: DeviceSecretSchema.make(
    base64UrlOf(randomBytes(deviceSecretBytes))
  ),
}));

export const newPairingCode = Effect.sync(() =>
  PairingCodeSchema.make(
    Array.from(
      randomBytes(pairingCodeLength),
      (byte) => pairingCodeAlphabet[byte % pairingCodeAlphabet.length]
    ).join("")
  )
);
