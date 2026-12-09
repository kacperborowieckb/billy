import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import type { DeviceCredential } from "@repo/contracts/device-socket";
import { PairedDeviceSchema, PairingCodeSchema } from "@repo/contracts/pairing";
import type { PairingCode } from "@repo/contracts/pairing";
import {
  uploadFileField,
  uploadMetadataField,
  uploadMetadataText,
  uploadPath,
} from "@repo/contracts/upload";
import type { UploadMetadata } from "@repo/contracts/upload";
import { env } from "cloudflare:test";
import { Schema } from "effect";
import { expect } from "vitest";

import { addOwner, sendToEdge } from "./telegram-requests.ts";

let nextAddress = 1;

export const newAddress = () => {
  nextAddress += 1;
  return `198.51.100.${nextAddress}`;
};

export const pairingCodeRequest = (
  ownerId: string,
  token: string | null = env.OPERATOR_TOKEN
) =>
  sendToEdge(
    new Request("https://agent.test/operator/pairing-codes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify({ ownerId }),
    })
  );

export const newCode = async (ownerId: string) => {
  const response = await pairingCodeRequest(ownerId);
  expect(response.status).toBe(201);
  const { code } = await response.json<{ code: string }>();
  return PairingCodeSchema.make(code);
};

export const pairRequest = (body: unknown, address = newAddress()) =>
  sendToEdge(
    new Request("https://agent.test/app/pair", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": address,
      },
      body: JSON.stringify(body),
    })
  );

export const pair = async (code: PairingCode) => {
  const response = await pairRequest({ code, deviceName: "iPhone" });
  expect(response.status).toBe(201);
  return Schema.decodeUnknownSync(PairedDeviceSchema)(await response.json());
};

export const pairedOwner = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  const device = await pair(await newCode(ownerId));
  return { ownerId, device };
};

export const socketRequest = (
  authorization: string | null,
  { upgrade = true, address = newAddress() } = {}
) =>
  sendToEdge(
    new Request("https://agent.test/app/socket", {
      headers: {
        "CF-Connecting-IP": address,
        ...(upgrade ? { Upgrade: "websocket" } : {}),
        ...(authorization === null ? {} : { Authorization: authorization }),
      },
    })
  );

export const nextFrame = (socket: WebSocket) =>
  // oxlint-disable-next-line promise/avoid-new
  new Promise<unknown>((resolve) => {
    socket.addEventListener(
      "message",
      (event) => {
        resolve(JSON.parse(String(event.data)));
      },
      { once: true }
    );
  });

export const openSocket = async (credential: DeviceCredential) => {
  const response = await socketRequest(deviceAuthorizationOf(credential));
  expect(response.status).toBe(101);
  const socket = response.webSocket;
  if (socket === null) {
    throw new Error("The Edge answered 101 with no WebSocket");
  }
  const connected = nextFrame(socket);
  socket.accept();
  return { socket, connected };
};

export const uploadRequest = (
  credential: DeviceCredential | null,
  metadata: UploadMetadata | string,
  bytes: Uint8Array = new Uint8Array()
) => {
  const form = new FormData();
  form.append(
    uploadMetadataField,
    typeof metadata === "string" ? metadata : uploadMetadataText(metadata)
  );
  if (bytes.byteLength > 0) {
    form.append(uploadFileField, new Blob([bytes]), "upload");
  }
  return sendToEdge(
    new Request(`https://agent.test${uploadPath}`, {
      method: "POST",
      headers: {
        "CF-Connecting-IP": newAddress(),
        ...(credential === null
          ? {}
          : { Authorization: deviceAuthorizationOf(credential) }),
      },
      body: form,
    })
  );
};
