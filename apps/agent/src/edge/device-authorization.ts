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
  const credential = deviceCredentialOfAuthorization(
    request.headers.get("Authorization")
  );
  if (Option.isNone(credential)) {
    yield* recordRefusal("bad_device_secret", undefined, startedAt);
    return refused(401);
  }
  const { deviceId, deviceSecret } = credential.value;
  const directory = yield* Directory;
  const device = yield* directory.findDevice(deviceId);
  const presentedHash = yield* sha256Hex(deviceSecret);
  if (
    Option.isNone(device) ||
    !matchesSecret(presentedHash, device.value.secretHash)
  ) {
    yield* recordRefusal("bad_device_secret", undefined, startedAt);
    return refused(401);
  }
  if (
    yield* isOverLimit(
      limiter,
      `${limitKeyPrefix}device:${deviceId}`,
      startedAt
    )
  ) {
    return refused(429);
  }
  const { ownerId, status } = device.value;
  if (status !== "active") {
    yield* recordRefusal("owner_not_active", ownerId, startedAt);
    return refused(403);
  }
  return {
    _tag: "Authorized",
    deviceId,
    ownerId,
  } satisfies DeviceAuthorization;
});
