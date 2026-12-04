import { Data, Effect, Schema } from "effect";

import {
  OperatorDeviceListSchema,
  OperatorRevokedDeviceSchema,
} from "../src/edge/operator-contract.ts";
import type { OperatorDeviceList } from "../src/edge/operator-contract.ts";
import { operatorGet, operatorPost } from "./operator-request.ts";

export class DeviceRequestRefused extends Data.TaggedError(
  "DeviceRequestRefused"
)<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker refused the device request (${this.status}): ${this.detail}`;
  }
}

interface OperatorTarget {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
}

const bodyOrRefusal = Effect.fnUntraced(function* bodyOrRefusal(
  response: Response
) {
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 200) {
    return yield* new DeviceRequestRefused({
      status: response.status,
      detail: body,
    });
  }
  return body;
});

export const listDevices = Effect.fnUntraced(function* listDevices({
  workerUrl,
  token,
  ownerId,
}: OperatorTarget) {
  const response = yield* operatorGet({
    workerUrl,
    path: "/operator/devices",
    token,
    query: { ownerId },
  });
  return Schema.decodeUnknownSync(
    Schema.fromJsonString(OperatorDeviceListSchema)
  )(yield* bodyOrRefusal(response));
});

export const revokeDevice = Effect.fnUntraced(function* revokeDevice(
  { workerUrl, token, ownerId }: OperatorTarget,
  deviceId: string
) {
  const response = yield* operatorPost({
    workerUrl,
    path: "/operator/devices/revoke",
    token,
    body: { ownerId, deviceId },
  });
  return Schema.decodeUnknownSync(
    Schema.fromJsonString(OperatorRevokedDeviceSchema)
  )(yield* bodyOrRefusal(response));
});

export const renderDeviceList = ({ devices }: OperatorDeviceList) =>
  devices.length === 0
    ? "The Owner has no paired Device."
    : devices
        .map(
          ({ deviceId, deviceName, pairedAt }) =>
            `${deviceId}  ${deviceName}  paired ${pairedAt}`
        )
        .join("\n");
