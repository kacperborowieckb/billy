import type { Pairing } from "@repo/contracts/device-socket";
import {
  DeviceListAnswerSchema,
  devicesPath,
  RevokeDeviceAnswerSchema,
  revokeDevicePath,
} from "@repo/contracts/devices";
import type { DeviceRefusal, DeviceSummary } from "@repo/contracts/devices";
import type { DeviceId } from "@repo/contracts/pairing";
import { Option, Schema } from "effect";

import { deviceRequest, postJson } from "./device-request";

export type DevicesResult<Value> =
  | { readonly kind: "done"; readonly value: Value }
  | { readonly kind: "notPaired" }
  | { readonly kind: "refused"; readonly message: string };

const refusalMessages: Record<DeviceRefusal["refusal"], string> = {
  invalid_request: "The app sent a request that Billy does not know.",
  no_such_device: "This device is not paired anymore.",
  too_many_attempts: "Too many tries. Wait a minute, then try again.",
};

const unreachable = {
  kind: "refused",
  message: "Billy did not answer. Check the network and try again.",
} as const;

type Reply =
  | { readonly kind: "notPaired" }
  | { readonly kind: "refused"; readonly message: string }
  | { readonly kind: "body"; readonly body: unknown };

const replyOf = async (response: Response | null): Promise<Reply> => {
  if (response === null) {
    return unreachable;
  }
  if (response.status === 401) {
    return { kind: "notPaired" };
  }
  return {
    kind: "body",
    body: await response.json().catch(() => null),
  };
};

const refused = ({ refusal }: DeviceRefusal) =>
  ({ kind: "refused", message: refusalMessages[refusal] }) as const;

export const listDevices = async (
  pairing: Pairing
): Promise<DevicesResult<readonly DeviceSummary[]>> => {
  const reply = await replyOf(
    await deviceRequest(pairing, devicesPath, { method: "GET" })
  );
  if (reply.kind !== "body") {
    return reply;
  }
  return Option.match(
    Schema.decodeUnknownOption(DeviceListAnswerSchema)(reply.body),
    {
      onNone: () => unreachable,
      onSome: (answer) =>
        "refusal" in answer
          ? refused(answer)
          : { kind: "done", value: answer.devices },
    }
  );
};

export const revokeDevice = async (
  pairing: Pairing,
  deviceId: DeviceId
): Promise<DevicesResult<DeviceId>> => {
  const reply = await replyOf(
    await deviceRequest(pairing, revokeDevicePath, postJson({ deviceId }))
  );
  if (reply.kind !== "body") {
    return reply;
  }
  return Option.match(
    Schema.decodeUnknownOption(RevokeDeviceAnswerSchema)(reply.body),
    {
      onNone: () => unreachable,
      onSome: (answer) =>
        "refusal" in answer
          ? refused(answer)
          : { kind: "done", value: answer.revoked },
    }
  );
};

export const isRevoked = async (pairing: Pairing) => {
  const response = await deviceRequest(pairing, devicesPath, {
    method: "GET",
  });
  return response?.status === 401;
};
