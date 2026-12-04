import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import type { DeviceCredential } from "@repo/contracts/device-socket";
import {
  DeviceListSchema,
  RevokeDeviceAnswerSchema,
} from "@repo/contracts/devices";
import { OwnerProofTokenAnswerSchema } from "@repo/contracts/owner-proof";
import { env } from "cloudflare:test";
import { Effect, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Directory } from "../src/directory/directory.ts";
import { forgetDevicesAndCloseSockets } from "../src/edge/device-management.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { showDevicesToolName } from "../src/pairing/show-devices-tool-name.ts";
import {
  newAddress,
  newCode,
  nextFrame,
  openSocket,
  pair,
  pairedOwner,
  socketRequest,
} from "./device-requests.ts";
import { useFakeClock } from "./fake-clock.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { nowSeconds, signedLogin } from "./mcp-connect-requests.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const deviceRevokedCloseCode = 4403;

const listRequest = (device: DeviceCredential) =>
  sendToEdge(
    new Request("https://agent.test/app/devices", {
      headers: {
        "CF-Connecting-IP": newAddress(),
        Authorization: deviceAuthorizationOf(device),
      },
    })
  );

const revokeRequest = (device: DeviceCredential, body: unknown) =>
  sendToEdge(
    new Request("https://agent.test/app/devices/revoke", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": newAddress(),
        Authorization: deviceAuthorizationOf(device),
      },
      body: JSON.stringify(body),
    })
  );

const operatorRequest = (path: string, body?: unknown) =>
  sendToEdge(
    new Request(`https://agent.test${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPERATOR_TOKEN}`,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  );

const listOf = async (device: DeviceCredential) => {
  const response = await listRequest(device);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return Schema.decodeUnknownSync(DeviceListSchema)(await response.json());
};

const closeOf = (socket: WebSocket) =>
  // oxlint-disable-next-line promise/avoid-new
  new Promise<number>((resolve) => {
    socket.addEventListener("close", (event) => resolve(event.code), {
      once: true,
    });
  });

const connectedSocket = async (device: DeviceCredential) => {
  const { socket, connected } = await openSocket(device);
  await connected;
  return {
    revokedFrame: nextFrame(socket),
    closed: closeOf(socket),
    isOpen: () => socket.readyState === WebSocket.OPEN,
  };
};

const expectRevoked = async ({
  revokedFrame,
  closed,
}: Awaited<ReturnType<typeof connectedSocket>>) => {
  expect(await revokedFrame).toEqual({ _tag: "DeviceRevoked" });
  expect(await closed).toBe(deviceRevokedCloseCode);
};

const connectStatusOf = async (device: DeviceCredential) => {
  const response = await socketRequest(deviceAuthorizationOf(device));
  response.webSocket?.accept();
  response.webSocket?.close();
  return response.status;
};

const deviceCountOf = async (device: DeviceCredential) => {
  const { devices } = await listOf(device);
  return devices.length;
};

const listStatusOf = async (device: DeviceCredential) => {
  const response = await listRequest(device);
  return response.status;
};

const secondDeviceOf = async (ownerId: string) => pair(await newCode(ownerId));

const loginOf = (telegramUserId: number) =>
  signedLogin({
    id: String(telegramUserId),
    first_name: "Owner",
    auth_date: String(nowSeconds()),
  });

const getDevicesPage = (params: URLSearchParams) =>
  sendToEdge(new Request(`https://agent.test/app/your-devices?${params}`));

const postDevicesPage = (params: URLSearchParams, revoke: string) => {
  const form = new URLSearchParams(params);
  form.set("revoke", revoke);
  return sendToEdge(
    new Request("https://agent.test/app/your-devices", {
      method: "POST",
      headers: { "CF-Connecting-IP": newAddress() },
      body: form,
    })
  );
};

const devicesPageToken = async (device: DeviceCredential) => {
  const response = await sendToEdge(
    new Request("https://agent.test/app/owner-proof-token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": newAddress(),
        Authorization: deviceAuthorizationOf(device),
      },
      body: JSON.stringify({ edgePath: "/app/your-devices" }),
    })
  );
  expect(response.status).toBe(201);
  const answer = Schema.decodeUnknownSync(OwnerProofTokenAnswerSchema)(
    await response.json()
  );
  if ("refusal" in answer) {
    throw new Error(`The token was refused: ${answer.refusal}`);
  }
  return new URLSearchParams([["owner_proof", answer.token]]);
};

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe("the app lists the Devices", () => {
  it("lists only the Devices of its own Owner and marks this Device", async () => {
    const { ownerId, device } = await pairedOwner(586_001);
    const second = await secondDeviceOf(ownerId);
    const other = await pairedOwner(586_002);

    const { devices } = await listOf(device);

    expect(devices.map(({ deviceId }) => deviceId).toSorted()).toEqual(
      [device.deviceId, second.deviceId].toSorted()
    );
    expect(devices.find(({ thisDevice }) => thisDevice)?.deviceId).toBe(
      device.deviceId
    );
    expect(devices.map(({ deviceName }) => deviceName)).toEqual([
      "iPhone",
      "iPhone",
    ]);
    expect(
      devices.some(({ deviceId }) => deviceId === other.device.deviceId)
    ).toBe(false);
  });

  it("refuses a request with a wrong secret", async () => {
    const first = await pairedOwner(586_003);
    const second = await pairedOwner(586_004);

    const response = await listRequest({
      deviceId: first.device.deviceId,
      deviceSecret: second.device.deviceSecret,
    });

    expect(response.status).toBe(401);
  });
});

describe("a revoke from the app", () => {
  it("closes the open socket of another Device of the Owner and refuses its next connect", async () => {
    const { ownerId, device } = await pairedOwner(586_010);
    const lost = await secondDeviceOf(ownerId);
    const lostSocket = await connectedSocket(lost);

    const response = await revokeRequest(device, { deviceId: lost.deviceId });

    expect(response.status).toBe(200);
    expect(
      Schema.decodeUnknownSync(RevokeDeviceAnswerSchema)(await response.json())
    ).toEqual({ revoked: lost.deviceId });
    await expectRevoked(lostSocket);
    expect(await connectStatusOf(lost)).toBe(401);
    expect(await connectStatusOf(device)).toBe(101);
    expect(await deviceCountOf(device)).toBe(1);
  });

  it("unpairs this Device: its own socket closes and its secret stops working", async () => {
    const { device } = await pairedOwner(586_011);
    const ownSocket = await connectedSocket(device);

    const response = await revokeRequest(device, {
      deviceId: device.deviceId,
    });

    expect(response.status).toBe(200);
    await expectRevoked(ownSocket);
    expect(await connectStatusOf(device)).toBe(401);
    expect(await listStatusOf(device)).toBe(401);
  });

  it("cannot revoke a Device of another Owner", async () => {
    const { device } = await pairedOwner(586_012);
    const other = await pairedOwner(586_013);
    const otherSocket = await connectedSocket(other.device);

    const response = await revokeRequest(device, {
      deviceId: other.device.deviceId,
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ refusal: "no_such_device" });
    expect(await connectStatusOf(other.device)).toBe(101);
    expect(otherSocket.isOpen()).toBe(true);
    expect(await deviceCountOf(other.device)).toBe(1);
  });

  it("refuses a body with no Device id", async () => {
    const { device } = await pairedOwner(586_014);

    const response = await revokeRequest(device, { deviceId: "short" });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ refusal: "invalid_request" });
  });
});

describe("a revoke by the Operator", () => {
  it("lists the Devices and revokes one, which closes its open socket", async () => {
    const { ownerId, device } = await pairedOwner(586_020);
    const deviceSocket = await connectedSocket(device);

    const listed = await operatorRequest(
      `/operator/devices?ownerId=${ownerId}`
    );
    expect(listed.status).toBe(200);
    const { devices } = await listed.json<{
      devices: { deviceId: string; secretHash?: string }[];
    }>();
    expect(devices.map(({ deviceId }) => deviceId)).toEqual([device.deviceId]);
    expect(devices[0]?.secretHash).toBeUndefined();

    const revoked = await operatorRequest("/operator/devices/revoke", {
      ownerId,
      deviceId: device.deviceId,
    });

    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toEqual({ revoked: device.deviceId });
    await expectRevoked(deviceSocket);
    expect(await connectStatusOf(device)).toBe(401);
  });

  it("answers 404 for a Device of another Owner and 401 without the Operator token", async () => {
    const { ownerId } = await pairedOwner(586_021);
    const other = await pairedOwner(586_022);

    const wrongOwner = await operatorRequest("/operator/devices/revoke", {
      ownerId,
      deviceId: other.device.deviceId,
    });
    const noToken = await sendToEdge(
      new Request("https://agent.test/operator/devices/revoke", {
        method: "POST",
        body: JSON.stringify({ ownerId, deviceId: other.device.deviceId }),
      })
    );

    expect(wrongOwner.status).toBe(404);
    expect(noToken.status).toBe(401);
    expect(await connectStatusOf(other.device)).toBe(101);
  });
});

describe("the Your devices page", () => {
  it("lists the Devices of the Owner of the login with a Revoke button each", async () => {
    const { device } = await pairedOwner(586_030);
    const other = await pairedOwner(586_031);

    const response = await getDevicesPage(await loginOf(586_030));

    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain(`name="revoke" value="${device.deviceId}"`);
    expect(html).not.toContain(other.device.deviceId);
  });

  it("revokes a lost phone with a Telegram login, closes its socket, and uses up the login", async () => {
    const { ownerId, device } = await pairedOwner(586_032);
    const kept = await secondDeviceOf(ownerId);
    const lostSocket = await connectedSocket(device);
    const login = await loginOf(586_032);

    const response = await postDevicesPage(login, device.deviceId);

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("is revoked");
    await expectRevoked(lostSocket);
    expect(await connectStatusOf(device)).toBe(401);

    const again = await postDevicesPage(login, kept.deviceId);
    expect(again.status).toBe(403);
    expect(await connectStatusOf(kept)).toBe(101);
  });

  it("revokes nothing for a Device of another Owner", async () => {
    await pairedOwner(586_033);
    const other = await pairedOwner(586_034);

    const response = await postDevicesPage(
      await loginOf(586_033),
      other.device.deviceId
    );

    expect(response.status).toBe(404);
    expect(await connectStatusOf(other.device)).toBe(101);
  });

  it("refuses a login of a Telegram user who is not an Owner", async () => {
    const response = await getDevicesPage(await loginOf(586_035));

    expect(response.status).toBe(403);
  });

  it("takes an app token for this page in place of a Telegram login", async () => {
    const { ownerId, device } = await pairedOwner(586_036);
    const lost = await secondDeviceOf(ownerId);
    const lostSocket = await connectedSocket(lost);

    const shown = await getDevicesPage(await devicesPageToken(device));
    expect(shown.status).toBe(200);
    expect(await shown.text()).toContain(lost.deviceId);

    const response = await postDevicesPage(
      await devicesPageToken(device),
      lost.deviceId
    );

    expect(response.status).toBe(200);
    await expectRevoked(lostSocket);
  });
});

describe("Forget of the Devices", () => {
  it("deletes every Device of the Owner and sends the clear signal to each open socket", async () => {
    const { ownerId, device } = await pairedOwner(586_040);
    const second = await secondDeviceOf(ownerId);
    const sockets = [
      await connectedSocket(device),
      await connectedSocket(second),
    ];

    await Effect.runPromise(
      forgetDevicesAndCloseSockets(env, OwnerIdSchema.make(ownerId)).pipe(
        Effect.provide(Directory.layer(env.DIRECTORY))
      )
    );

    await Promise.all(sockets.map(expectRevoked));
    expect(await connectStatusOf(device)).toBe(401);
    expect(await connectStatusOf(second)).toBe(401);
  });
});

describe("the Your devices button", () => {
  it("comes after the reply as a login_url button that code writes", async () => {
    await addOwner(586_050);
    scriptModel([
      { callTool: showDevicesToolName, input: {} },
      { say: "Tap the button below." },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: 586_050, text: "I lost my phone" })
    );
    await vi.waitFor(() =>
      expect(fakeTelegram.sent.length).toBeGreaterThanOrEqual(2)
    );

    const [reply, button] = fakeTelegram.sent;
    expect(reply?.body.text).toBe("Tap the button below.");
    expect(button?.body).toEqual({
      chat_id: 586_050,
      text: "Your devices",
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "Your devices",
              login_url: { url: "https://edge.test.example/app/your-devices" },
            },
          ],
        ],
      },
    });
  });
});
