import {
  clientFrameOfText,
  serverFrameText,
} from "@repo/contracts/device-socket";
import type { ServerFrame } from "@repo/contracts/device-socket";
import { DeviceIdSchema } from "@repo/contracts/pairing";
import type { DeviceId } from "@repo/contracts/pairing";
import type { Connection } from "agents";
import { Option, Schema } from "effect";

export const deviceIdHeader = "X-Billy-Device-Id";

export const policyViolation = 1008;

const deviceTagPrefix = "device:";

export const deviceIdOfRequest = (request: Request) =>
  Schema.decodeUnknownOption(DeviceIdSchema)(
    request.headers.get(deviceIdHeader)
  );

export const deviceTagOf = (deviceId: DeviceId) =>
  `${deviceTagPrefix}${deviceId}`;

export const deviceTagsOfRequest = (request: Request) =>
  Option.match(deviceIdOfRequest(request), {
    onNone: () => [],
    onSome: (deviceId) => [deviceTagOf(deviceId)],
  });

const send = (connection: Connection, frame: ServerFrame) =>
  connection.send(serverFrameText(frame));

export const openDeviceSocket = (connection: Connection, request: Request) =>
  Option.match(deviceIdOfRequest(request), {
    onNone: () => connection.close(policyViolation, "No Device"),
    onSome: (deviceId) => send(connection, { _tag: "Connected", deviceId }),
  });

export const answerDeviceFrame = (connection: Connection, message: unknown) =>
  Option.match(clientFrameOfText(message), {
    onNone: () => connection.close(policyViolation, "Unknown frame"),
    onSome: (frame) => {
      switch (frame._tag) {
        case "Ping": {
          send(connection, { _tag: "Pong" });
          return;
        }
        default: {
          return frame._tag satisfies never;
        }
      }
    },
  });
