import {
  DeviceIdSchema,
  DeviceSecretSchema,
  pairingCodeAlphabet,
  pairingCodeLength,
  PairingCodeSchema,
} from "@repo/contracts/pairing";
import { Effect } from "effect";

const randomBytes = (length: number) =>
  crypto.getRandomValues(new Uint8Array(length));

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCodePoint(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/[=]+$/u, "");

const deviceIdBytes = 16;

const deviceSecretBytes = 32;

export const newDeviceCredential = Effect.sync(() => ({
  deviceId: DeviceIdSchema.make(base64Url(randomBytes(deviceIdBytes))),
  deviceSecret: DeviceSecretSchema.make(
    base64Url(randomBytes(deviceSecretBytes))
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
