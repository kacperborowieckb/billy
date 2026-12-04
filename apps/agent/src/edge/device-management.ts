import { RevokeDeviceRequestSchema } from "@repo/contracts/devices";
import type {
  DeviceList,
  DeviceRefusal,
  RevokedDevice,
} from "@repo/contracts/devices";
import type { DeviceId } from "@repo/contracts/pairing";
import { Clock, Effect, Option, Schema } from "effect";

import type { DeviceOfOwner } from "../directory/device-directory.ts";
import { Directory } from "../directory/directory.ts";
import type { OwnerId } from "../owner-id.ts";
import type { RevokedSockets } from "../personal-agent/device-socket.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { authorizeDevice } from "./device-authorization.ts";

const devicesLimitKeyPrefix = "devices-";

const noStore = { "Cache-Control": "no-store" };

const answer = (status: number, body: unknown) =>
  Response.json(body, { status, headers: noStore });

const refuse = (status: number, refusal: DeviceRefusal["refusal"]) =>
  answer(status, { refusal } satisfies DeviceRefusal);

export const closeDeviceSockets = (
  env: Env,
  ownerId: OwnerId,
  revoked: RevokedSockets
) =>
  Effect.tryPromise(async () => {
    const personalAgent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
    await personalAgent.closeRevokedDeviceSockets(revoked);
  });

export const revokeDeviceAndCloseSockets = Effect.fnUntraced(
  function* revokeDeviceAndCloseSockets(env: Env, device: DeviceOfOwner) {
    const directory = yield* Directory;
    const revoke = yield* directory.revokeDevice(device);
    yield* closeDeviceSockets(env, device.ownerId, [device.deviceId]);
    return revoke;
  }
);

export const forgetDevicesAndCloseSockets = Effect.fnUntraced(
  function* forgetDevicesAndCloseSockets(env: Env, ownerId: OwnerId) {
    const directory = yield* Directory;
    yield* directory.forgetDevices(ownerId);
    yield* closeDeviceSockets(env, ownerId, "EveryDevice");
  }
);

export const deviceListOf = Effect.fnUntraced(function* deviceListOf(
  ownerId: OwnerId,
  thisDevice: DeviceId | undefined
) {
  const directory = yield* Directory;
  const rows = yield* directory.listDevices(ownerId);
  return {
    devices: rows.map((row) => ({
      ...row,
      thisDevice: row.deviceId === thisDevice,
    })),
  } satisfies DeviceList;
});

const authorizeForDevices = (request: Request, env: Env, startedAt: number) =>
  authorizeDevice(
    request,
    { limiter: env.DEVICE_SOCKET_RATE_LIMIT, keyPrefix: devicesLimitKeyPrefix },
    startedAt
  );

const refusedAuthorization = (status: 401 | 403 | 429) =>
  status === 429
    ? refuse(429, "too_many_attempts")
    : new Response(null, { status });

export const handleListDevices = Effect.fnUntraced(function* handleListDevices(
  request: Request,
  env: Env
) {
  const startedAt = yield* Clock.currentTimeMillis;
  const device = yield* authorizeForDevices(request, env, startedAt);
  if (device._tag === "Refused") {
    return refusedAuthorization(device.status);
  }
  return answer(200, yield* deviceListOf(device.ownerId, device.deviceId));
});

export const handleRevokeDevice = Effect.fnUntraced(
  function* handleRevokeDevice(request: Request, env: Env) {
    const startedAt = yield* Clock.currentTimeMillis;
    const device = yield* authorizeForDevices(request, env, startedAt);
    if (device._tag === "Refused") {
      return refusedAuthorization(device.status);
    }
    const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(RevokeDeviceRequestSchema)),
      Effect.option
    );
    if (Option.isNone(body)) {
      return refuse(400, "invalid_request");
    }
    const { deviceId } = body.value;
    const revoke = yield* revokeDeviceAndCloseSockets(env, {
      ownerId: device.ownerId,
      deviceId,
    });
    return revoke === "Revoked"
      ? answer(200, { revoked: deviceId } satisfies RevokedDevice)
      : refuse(404, "no_such_device");
  }
);
