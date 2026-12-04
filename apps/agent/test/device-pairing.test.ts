import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import type { DeviceCredential } from "@repo/contracts/device-socket";
import {
  DeviceIdSchema,
  PairedDeviceSchema,
  PairingCodeSchema,
} from "@repo/contracts/pairing";
import type { PairingCode } from "@repo/contracts/pairing";
import { env } from "cloudflare:test";
import { Effect, Option, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { telegramIdentity } from "../src/channels/telegram/telegram-identity.ts";
import { deviceIdentityOf } from "../src/directory/device-directory.ts";
import { Directory } from "../src/directory/directory.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { sha256Hex } from "../src/sha256-hex.ts";
import { addOwner, sendToEdge } from "./telegram-requests.ts";

let nextAddress = 1;

const newAddress = () => {
  nextAddress += 1;
  return `198.51.100.${nextAddress}`;
};

const inDirectory = <A, E>(effect: Effect.Effect<A, E, Directory>) =>
  Effect.runPromise(
    effect.pipe(Effect.provide(Directory.layer(env.DIRECTORY)))
  );

const pairingCodeRequest = (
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

const newCode = async (ownerId: string) => {
  const response = await pairingCodeRequest(ownerId);
  expect(response.status).toBe(201);
  const { code } = await response.json<{ code: string }>();
  return PairingCodeSchema.make(code);
};

const pairRequest = (body: unknown, address = newAddress()) =>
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

const pair = async (code: PairingCode) => {
  const response = await pairRequest({ code, deviceName: "iPhone" });
  expect(response.status).toBe(201);
  return Schema.decodeUnknownSync(PairedDeviceSchema)(await response.json());
};

const pairedOwner = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  const device = await pair(await newCode(ownerId));
  return { ownerId, device };
};

const socketRequest = (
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

const nextFrame = (socket: WebSocket) =>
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

const openSocket = async (credential: DeviceCredential) => {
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

type EdgeAnswer = Response | Promise<Response>;

const statusOf = async (answer: EdgeAnswer) => {
  const response = await answer;
  return response.status;
};

const repeat = (times: number, send: () => EdgeAnswer) =>
  Promise.all(Array.from({ length: times }, send));

const ownerOfDevice = (deviceId: DeviceCredential["deviceId"]) =>
  inDirectory(
    Directory.pipe(
      Effect.flatMap((directory) =>
        directory.findOwner(deviceIdentityOf(deviceId))
      )
    )
  );

const deviceRowsOf = async (ownerId: string) => {
  const { results } = await env.DIRECTORY.prepare(
    "SELECT * FROM devices WHERE owner_id = ?"
  )
    .bind(ownerId)
    .all<Record<string, string>>();
  return results;
};

const pairingCodeCountOf = async (ownerId: string) => {
  const row = await env.DIRECTORY.prepare(
    "SELECT count(*) AS count FROM pairing_codes WHERE owner_id = ?"
  )
    .bind(ownerId)
    .first<{ count: number }>();
  return row?.count;
};

describe("the Operator makes a pairing code", () => {
  it("makes a code that is valid for 10 minutes and stores only its hash", async () => {
    const ownerId = await addOwner(582_001);
    const before = Date.now();

    const response = await pairingCodeRequest(ownerId);

    expect(response.status).toBe(201);
    const { code, expiresAt } = await response.json<{
      code: string;
      expiresAt: string;
    }>();
    expect(
      Option.isSome(Schema.decodeUnknownOption(PairingCodeSchema)(code))
    ).toBe(true);
    const lifetime = Date.parse(expiresAt) - before;
    expect(lifetime).toBeGreaterThan(9 * 60_000);
    expect(lifetime).toBeLessThanOrEqual(10 * 60_000 + 1000);
    const stored = await env.DIRECTORY.prepare(
      "SELECT code_hash FROM pairing_codes WHERE owner_id = ?"
    )
      .bind(ownerId)
      .all<{ code_hash: string }>();
    expect(stored.results).toEqual([
      { code_hash: await Effect.runPromise(sha256Hex(code)) },
    ]);
  });

  it("refuses a request without the Operator token and an unknown Owner", async () => {
    const ownerId = await addOwner(582_002);

    expect(await statusOf(pairingCodeRequest(ownerId, null))).toBe(401);
    expect(await statusOf(pairingCodeRequest(ownerId, "wrong-token"))).toBe(
      401
    );
    expect(await statusOf(pairingCodeRequest("no-such-owner"))).toBe(404);
    expect(await pairingCodeCountOf(ownerId)).toBe(0);
  });
});

describe("a Device pairs with a code", () => {
  it("gets a device secret, and the Directory maps app:<deviceId> to the Owner", async () => {
    const { ownerId, device } = await pairedOwner(582_010);

    expect(
      await inDirectory(
        Directory.pipe(
          Effect.flatMap((directory) =>
            directory.findOwner(deviceIdentityOf(device.deviceId))
          )
        )
      )
    ).toEqual(Option.some({ ownerId, status: "active" }));
  });

  it("never stores the device secret in plain text", async () => {
    const { ownerId, device } = await pairedOwner(582_011);

    const rows = await deviceRowsOf(ownerId);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.secret_hash).toBe(
      await Effect.runPromise(sha256Hex(device.deviceSecret))
    );
    expect(JSON.stringify(rows)).not.toContain(device.deviceSecret);
  });

  it("refuses a wrong, an expired, or a used code and pairs nothing", async () => {
    const ownerId = await addOwner(582_012);
    const code = await newCode(ownerId);
    const expiredCode = PairingCodeSchema.make("zzzzzzzzzzzzzzzzzzzz");
    await inDirectory(
      Directory.pipe(
        Effect.flatMap((directory) =>
          Effect.gen(function* addExpiredCode() {
            yield* directory.addPairingCode({
              ownerId: OwnerIdSchema.make(ownerId),
              codeHash: yield* sha256Hex(expiredCode),
              now: "2026-01-01T00:00:00.000Z",
              expiresAt: "2026-01-01T00:10:00.000Z",
            });
          })
        )
      )
    );

    const wrong = await pairRequest({
      code: "0000000000000000000a",
      deviceName: "iPhone",
    });
    const expired = await pairRequest({
      code: expiredCode,
      deviceName: "iPhone",
    });
    await pair(code);
    const used = await pairRequest({ code, deviceName: "iPhone" });

    const refused = [wrong, expired, used];
    expect(refused.map(({ status }) => status)).toEqual([401, 401, 401]);
    expect(
      await Promise.all(refused.map((response) => response.json()))
    ).toEqual(Array.from({ length: 3 }, () => ({ refusal: "code_refused" })));
    expect(await deviceRowsOf(ownerId)).toHaveLength(1);
  });

  it("refuses a request with no valid code or device name", async () => {
    const responses = await Promise.all(
      [
        {},
        { code: "short", deviceName: "iPhone" },
        { code: "0000000000000000000b", deviceName: "" },
      ].map((body) => pairRequest(body))
    );

    expect(responses.map(({ status }) => status)).toEqual([400, 400, 400]);
    expect(
      await Promise.all(responses.map((response) => response.json()))
    ).toEqual(
      Array.from({ length: 3 }, () => ({ refusal: "invalid_request" }))
    );
  });

  it("refuses too many attempts from one IP address, also with the right code", async () => {
    const ownerId = await addOwner(582_013);
    const code = await newCode(ownerId);
    const address = newAddress();
    await repeat(10, () =>
      pairRequest(
        { code: "00000000000000000000", deviceName: "iPhone" },
        address
      )
    );

    const response = await pairRequest({ code, deviceName: "iPhone" }, address);

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ refusal: "too_many_attempts" });
    expect(await deviceRowsOf(ownerId)).toHaveLength(0);
  });

  it("refuses too many attempts with one code from many IP addresses", async () => {
    const code = PairingCodeSchema.make("11111111111111111111");
    await repeat(10, () => pairRequest({ code, deviceName: "iPhone" }));

    const response = await pairRequest({ code, deviceName: "iPhone" });

    expect(response.status).toBe(429);
  });
});

describe("a Device opens its socket", () => {
  it("connects to the Personal Agent of its Owner with its device secret", async () => {
    const { device } = await pairedOwner(582_020);

    const { socket, connected } = await openSocket(device);

    expect(await connected).toEqual({
      _tag: "Connected",
      deviceId: device.deviceId,
    });
    const pong = nextFrame(socket);
    socket.send(JSON.stringify({ _tag: "Ping" }));
    expect(await pong).toEqual({ _tag: "Pong" });
    socket.close();
  });

  it("refuses a socket with no secret, a wrong secret, or the secret of another Owner", async () => {
    const first = await pairedOwner(582_021);
    const second = await pairedOwner(582_022);
    const wrongSecret = deviceAuthorizationOf({
      deviceId: first.device.deviceId,
      deviceSecret: second.device.deviceSecret,
    });
    const unknownDevice = deviceAuthorizationOf({
      ...first.device,
      deviceId: DeviceIdSchema.make("Z".repeat(22)),
    });

    const responses = await Promise.all(
      [null, "Bearer nothing", wrongSecret, unknownDevice].map(
        (authorization) => socketRequest(authorization)
      )
    );

    expect(responses.map(({ status }) => status)).toEqual([401, 401, 401, 401]);
    expect(responses.map(({ webSocket }) => webSocket)).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it("resolves each app identity only to its own Owner", async () => {
    const first = await pairedOwner(582_023);
    const second = await pairedOwner(582_024);

    expect(await ownerOfDevice(first.device.deviceId)).toEqual(
      Option.some({ ownerId: first.ownerId, status: "active" })
    );
    expect(await ownerOfDevice(second.device.deviceId)).toEqual(
      Option.some({ ownerId: second.ownerId, status: "active" })
    );
  });

  it("refuses a request that is not a WebSocket upgrade", async () => {
    const { device } = await pairedOwner(582_025);

    const response = await socketRequest(deviceAuthorizationOf(device), {
      upgrade: false,
    });

    expect(response.status).toBe(426);
  });

  it("refuses the socket of a suspended Owner", async () => {
    const { ownerId, device } = await pairedOwner(582_026);
    await env.DIRECTORY.prepare(
      "UPDATE owners SET status = 'suspended' WHERE owner_id = ?"
    )
      .bind(ownerId)
      .run();

    const response = await socketRequest(deviceAuthorizationOf(device));

    expect(response.status).toBe(403);
  });

  it("does not lock out a Device when others send wrong secrets for its id", async () => {
    const first = await pairedOwner(582_027);
    const second = await pairedOwner(582_028);
    const wrongSecret = deviceAuthorizationOf({
      deviceId: first.device.deviceId,
      deviceSecret: second.device.deviceSecret,
    });
    const refused = await repeat(40, () => socketRequest(wrongSecret));

    const { socket, connected } = await openSocket(first.device);

    expect(new Set(refused.map(({ status }) => status))).toEqual(
      new Set([401])
    );
    expect(await connected).toEqual({
      _tag: "Connected",
      deviceId: first.device.deviceId,
    });
    socket.close();
  });

  it("refuses too many connects of one Device with its right secret", async () => {
    const { device } = await pairedOwner(582_029);
    const authorization = deviceAuthorizationOf(device);
    const accepted = await repeat(30, () => socketRequest(authorization));
    for (const { webSocket } of accepted) {
      webSocket?.accept();
      webSocket?.close();
    }

    const response = await socketRequest(authorization);

    expect(accepted.map(({ status }) => status)).toEqual(
      Array.from({ length: 30 }, () => 101)
    );
    expect(response.status).toBe(429);
  });
});

describe("Forget of the Owner", () => {
  it("deletes the Devices, their app identities, and the open codes, and keeps the rest", async () => {
    const forgotten = await pairedOwner(582_030);
    await newCode(forgotten.ownerId);
    const kept = await pairedOwner(582_031);

    await inDirectory(
      Directory.pipe(
        Effect.flatMap((directory) =>
          directory.forgetDevices(OwnerIdSchema.make(forgotten.ownerId))
        )
      )
    );

    expect(await deviceRowsOf(forgotten.ownerId)).toEqual([]);
    expect(await pairingCodeCountOf(forgotten.ownerId)).toBe(0);
    expect(await ownerOfDevice(forgotten.device.deviceId)).toEqual(
      Option.none()
    );
    expect(
      await statusOf(socketRequest(deviceAuthorizationOf(forgotten.device)))
    ).toBe(401);
    expect(
      await inDirectory(
        Directory.pipe(
          Effect.flatMap((directory) =>
            directory.findOwner(telegramIdentity(582_030))
          )
        )
      )
    ).toEqual(Option.some({ ownerId: forgotten.ownerId, status: "active" }));
    expect(await deviceRowsOf(kept.ownerId)).toHaveLength(1);
    expect(await ownerOfDevice(kept.device.deviceId)).toEqual(
      Option.some({ ownerId: kept.ownerId, status: "active" })
    );
  });
});
