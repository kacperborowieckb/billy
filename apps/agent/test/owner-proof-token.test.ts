import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import type { DeviceCredential } from "@repo/contracts/device-socket";
import {
  OwnerProofTokenAnswerSchema,
  ownerProofTokenField,
  ownerProofTokenLifetimeSeconds,
} from "@repo/contracts/owner-proof";
import { env } from "cloudflare:test";
import { Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { newAddress, pair, newCode, pairedOwner } from "./device-requests.ts";
import { useFakeClock } from "./fake-clock.ts";
import { resetFakes } from "./fakes.ts";
import {
  authorizationUrlOf,
  getConsent,
  loginOf,
  pendingOAuthCountOf,
  postConsent,
  startedAuthorizationOf,
} from "./mcp-connect-requests.ts";
import { sendToEdge } from "./telegram-requests.ts";

const tokenRequest = (
  authorization: string | null,
  body: unknown,
  address = newAddress()
) =>
  sendToEdge(
    new Request("https://agent.test/app/owner-proof-token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": address,
        ...(authorization === null ? {} : { Authorization: authorization }),
      },
      body: JSON.stringify(body),
    })
  );

const tokenFor = async (device: DeviceCredential, edgePath: string) => {
  const response = await tokenRequest(deviceAuthorizationOf(device), {
    edgePath,
  });
  expect(response.status).toBe(201);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const answer = Schema.decodeUnknownSync(OwnerProofTokenAnswerSchema)(
    await response.json()
  );
  if ("refusal" in answer) {
    throw new Error(`The token was refused: ${answer.refusal}`);
  }
  return answer.token;
};

const mcpPath = (ownerId: string) =>
  `/mcp/connect?c=${testMcpCatalogId}&r=${env.MCP_HUB.idFromName(ownerId).toString()}`;

const mcpParams = (ownerId: string, token: string) => {
  const params = new URLSearchParams(mcpPath(ownerId).split("?")[1]);
  params.set(ownerProofTokenField, token);
  return params;
};

const tokenParams = (token: string) =>
  new URLSearchParams([[ownerProofTokenField, token]]);

const getPhonePage = (params: URLSearchParams) =>
  sendToEdge(new Request(`https://agent.test/app/connect?${params}`));

const postPhonePage = (params: URLSearchParams) =>
  sendToEdge(
    new Request("https://agent.test/app/connect", {
      method: "POST",
      headers: { "CF-Connecting-IP": newAddress() },
      body: params,
    })
  );

const codeCountOf = async (ownerId: string) => {
  const row = await env.DIRECTORY.prepare(
    "SELECT count(*) AS count FROM pairing_codes WHERE owner_id = ?"
  )
    .bind(ownerId)
    .first<{ count: number }>();
  return row?.count ?? 0;
};

const deleteDevice = async ({ deviceId }: DeviceCredential) => {
  await env.DIRECTORY.batch([
    env.DIRECTORY.prepare(
      "DELETE FROM channel_identities WHERE channel_identity = ?"
    ).bind(`app:${deviceId}`),
    env.DIRECTORY.prepare("DELETE FROM devices WHERE device_id = ?").bind(
      deviceId
    ),
  ]);
};

const withDeviceId = (token: string, deviceId: string) =>
  [deviceId, ...token.split(".").slice(1)].join(".");

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe("the Owner proof token route", () => {
  it("makes a token for an Owner proof page that ends after 2 minutes", async () => {
    const { device } = await pairedOwner(589_001);
    const before = Date.now();

    const response = await tokenRequest(deviceAuthorizationOf(device), {
      edgePath: "/app/connect",
    });
    const answer = Schema.decodeUnknownSync(OwnerProofTokenAnswerSchema)(
      await response.json()
    );

    expect(response.status).toBe(201);
    expect("expiresAt" in answer).toBe(true);
    const expiresAt = "expiresAt" in answer ? Date.parse(answer.expiresAt) : 0;
    expect(expiresAt - before).toBeLessThanOrEqual(
      ownerProofTokenLifetimeSeconds * 1000
    );
    expect(expiresAt - before).toBeGreaterThan(
      (ownerProofTokenLifetimeSeconds - 2) * 1000
    );
  });

  it("refuses a missing or wrong device secret", async () => {
    const { device } = await pairedOwner(589_002);
    const other = await pairedOwner(589_003);

    const missing = await tokenRequest(null, { edgePath: "/app/connect" });
    const wrong = await tokenRequest(
      deviceAuthorizationOf({
        deviceId: device.deviceId,
        deviceSecret: other.device.deviceSecret,
      }),
      { edgePath: "/app/connect" }
    );

    expect(missing.status).toBe(401);
    expect(wrong.status).toBe(401);
  });

  it("refuses a page that takes no Owner proof, and a path to another origin", async () => {
    const { device } = await pairedOwner(589_004);
    const authorization = deviceAuthorizationOf(device);

    const operatorPage = await tokenRequest(authorization, {
      edgePath: "/operator/owners",
    });
    const otherOrigin = await tokenRequest(authorization, {
      edgePath: "//evil.example/mcp/connect",
    });

    expect(operatorPage.status).toBe(400);
    expect(await operatorPage.json()).toEqual({
      refusal: "not_an_owner_proof_page",
    });
    expect(otherOrigin.status).toBe(400);
    expect(await otherOrigin.json()).toEqual({ refusal: "invalid_request" });
  });
});

describe("the Connect your phone page with an app token", () => {
  it("shows the page on a GET and makes one code on the POST", async () => {
    const { ownerId, device } = await pairedOwner(589_010);
    const token = await tokenFor(device, "/app/connect");

    const shown = await getPhonePage(tokenParams(token));
    const shownHtml = await shown.text();
    const made = await postPhonePage(tokenParams(token));

    expect(shown.status).toBe(200);
    expect(shownHtml).toContain("Show the pairing code");
    expect(shownHtml).toContain(`name="${ownerProofTokenField}"`);
    expect(shownHtml).not.toContain('name="hash"');
    expect(made.status).toBe(200);
    expect(await made.text()).toContain("Open in Billy");
    expect(await codeCountOf(ownerId)).toBe(1);
  });

  it("refuses a reused token", async () => {
    const { ownerId, device } = await pairedOwner(589_011);
    const token = await tokenFor(device, "/app/connect");

    const first = await postPhonePage(tokenParams(token));
    const second = await postPhonePage(tokenParams(token));

    expect(first.status).toBe(200);
    expect(second.status).toBe(403);
    expect(await codeCountOf(ownerId)).toBe(1);
  });

  it("refuses an expired token", async () => {
    const { ownerId, device } = await pairedOwner(589_012);
    const token = await tokenFor(device, "/app/connect");
    vi.setSystemTime(Date.now() + ownerProofTokenLifetimeSeconds * 1000);

    const shown = await getPhonePage(tokenParams(token));
    const made = await postPhonePage(tokenParams(token));

    expect(shown.status).toBe(403);
    expect(made.status).toBe(403);
    expect(await codeCountOf(ownerId)).toBe(0);
  });

  it("refuses the token of a revoked device", async () => {
    const { ownerId, device } = await pairedOwner(589_013);
    const token = await tokenFor(device, "/app/connect");
    await deleteDevice(device);

    const shown = await getPhonePage(tokenParams(token));
    const made = await postPhonePage(tokenParams(token));

    expect(shown.status).toBe(403);
    expect(made.status).toBe(403);
    expect(await codeCountOf(ownerId)).toBe(0);
  });

  it("refuses a token that names another device than the one it was signed for", async () => {
    const { ownerId, device } = await pairedOwner(589_014);
    const otherDevice = await pair(await newCode(ownerId));
    const token = await tokenFor(device, "/app/connect");

    const made = await postPhonePage(
      tokenParams(withDeviceId(token, otherDevice.deviceId))
    );

    expect(made.status).toBe(403);
    expect(await codeCountOf(ownerId)).toBe(0);
  });

  it("refuses a token that was signed for another page", async () => {
    const { ownerId, device } = await pairedOwner(589_015);
    const token = await tokenFor(device, mcpPath(ownerId));

    const made = await postPhonePage(tokenParams(token));

    expect(made.status).toBe(403);
    expect(await codeCountOf(ownerId)).toBe(0);
  });

  it("refuses an app token next to a Telegram login, and each proof in the field of the other", async () => {
    const { ownerId, device } = await pairedOwner(589_016);
    const token = await tokenFor(device, "/app/connect");
    const login = await loginOf(589_016, ownerId);
    login.delete("c");
    login.delete("r");

    const both = new URLSearchParams(login);
    both.set(ownerProofTokenField, token);
    const tokenAsLogin = new URLSearchParams(login);
    tokenAsLogin.set("hash", token);
    const loginAsToken = tokenParams(login.get("hash") ?? "");

    const answers = await Promise.all(
      [both, tokenAsLogin, loginAsToken].flatMap((params) => [
        getPhonePage(params),
        postPhonePage(params),
      ])
    );

    expect(answers.map(({ status }) => status)).toEqual(
      Array.from({ length: 6 }, () => 403)
    );
    expect(await codeCountOf(ownerId)).toBe(0);
  });
});

describe("the MCP consent page with an app token", () => {
  it("shows the consent page and starts the sign-in once", async () => {
    const { ownerId, device } = await pairedOwner(589_020);
    const token = await tokenFor(device, mcpPath(ownerId));
    const params = mcpParams(ownerId, token);

    const shown = await getConsent(params);
    const shownHtml = await shown.text();
    const first = await postConsent(params);
    const second = await postConsent(params);

    expect(shown.status).toBe(200);
    expect(shownHtml).toContain("Test server");
    expect(shownHtml).toContain(`name="${ownerProofTokenField}"`);
    await startedAuthorizationOf(first);
    expect(second.status).toBe(403);
    expect(await authorizationUrlOf(second)).toBeUndefined();
    expect(await pendingOAuthCountOf(ownerId)).toBe(1);
  });

  it("refuses the token of a device of another Owner and starts nothing", async () => {
    const { ownerId } = await pairedOwner(589_021);
    const other = await pairedOwner(589_022);
    const token = await tokenFor(other.device, mcpPath(ownerId));

    const shown = await getConsent(mcpParams(ownerId, token));
    const started = await postConsent(mcpParams(ownerId, token));

    expect(shown.status).toBe(403);
    expect(started.status).toBe(403);
    expect(await pendingOAuthCountOf(ownerId)).toBe(0);
    expect(await pendingOAuthCountOf(other.ownerId)).toBe(0);
  });

  it("refuses a Telegram login that carries an app token", async () => {
    const { ownerId, device } = await pairedOwner(589_023);
    const token = await tokenFor(device, mcpPath(ownerId));
    const params = await loginOf(589_023, ownerId);
    params.set(ownerProofTokenField, token);

    const started = await postConsent(params);

    expect(started.status).toBe(403);
    expect(await pendingOAuthCountOf(ownerId)).toBe(0);
  });
});
