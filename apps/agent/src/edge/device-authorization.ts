import { deviceCredentialOfAuthorization } from "@repo/contracts/device-socket";
import type { DeviceId } from "@repo/contracts/pairing";
import { Effect, Option } from "effect";

import { Directory } from "../directory/directory.ts";
import type { OwnerId } from "../owner-id.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { clientAddressOf, isOverLimit } from "./client-limits.ts";
import { recordRefusal } from "./refusal-metric.ts";
import { matchesSecret } from "./secret.ts";

export type DeviceAuthorization =
  | {
      readonly _tag: "Authorized";
      readonly deviceId: DeviceId;
      readonly ownerId: OwnerId;
    }
  | {
      readonly _tag: "Refused";
      readonly status: 401 | 403 | 429;
    };

const refused = (status: 401 | 403 | 429): DeviceAuthorization => ({
  _tag: "Refused",
  status,
});

export type PresentedDevice =
  | { readonly _tag: "Unknown" }
  | {
      readonly _tag: "NotActive" | "Active";
      readonly deviceId: DeviceId;
      readonly ownerId: OwnerId;
    };

export const presentedDeviceOf = Effect.fnUntraced(function* presentedDeviceOf(
  request: Request
) {
  const unknown: PresentedDevice = { _tag: "Unknown" };
  const credential = deviceCredentialOfAuthorization(
    request.headers.get("Authorization")
  );
  if (Option.isNone(credential)) {
    return unknown;
  }
  const { deviceId, deviceSecret } = credential.value;
  const directory = yield* Directory;
  const device = yield* directory.findDevice(deviceId);
  const presentedHash = yield* sha256Hex(deviceSecret);
  if (
    Option.isNone(device) ||
    !matchesSecret(presentedHash, device.value.secretHash)
  ) {
    return unknown;
  }
  const { ownerId, status } = device.value;
  return {
    _tag: status === "active" ? "Active" : "NotActive",
    deviceId,
    ownerId,
  } satisfies PresentedDevice;
});

export const ownerOfDevice = (request: Request) =>
  presentedDeviceOf(request).pipe(
    Effect.map((device) =>
      device._tag === "Active"
        ? Option.some(device.ownerId)
        : Option.none<OwnerId>()
    )
  );

export interface DeviceLimit {
  readonly limiter: RateLimit;
  readonly keyPrefix: string;
}

export const authorizeDevice = Effect.fnUntraced(function* authorizeDevice(
  request: Request,
  { limiter, keyPrefix: limitKeyPrefix }: DeviceLimit,
  startedAt: number
) {
  if (
    yield* isOverLimit(
      limiter,
      `${limitKeyPrefix}ip:${clientAddressOf(request)}`,
      startedAt
    )
  ) {
    return refused(429);
  }
  const device = yield* presentedDeviceOf(request);
  if (device._tag === "Unknown") {
    yield* recordRefusal("bad_device_secret", undefined, startedAt);
    return refused(401);
  }
  const { deviceId, ownerId } = device;
  if (
    yield* isOverLimit(
      limiter,
      `${limitKeyPrefix}device:${deviceId}`,
      startedAt
    )
  ) {
    return refused(429);
  }
  if (device._tag === "NotActive") {
    yield* recordRefusal("owner_not_active", ownerId, startedAt);
    return refused(403);
  }
  return {
    _tag: "Authorized",
    deviceId,
    ownerId,
  } satisfies DeviceAuthorization;
});
