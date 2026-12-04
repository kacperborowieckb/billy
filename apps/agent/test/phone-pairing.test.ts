import {
  PairedDeviceSchema,
  pairingTargetOfLink,
} from "@repo/contracts/pairing";
import type { PairingTarget } from "@repo/contracts/pairing";
import { env } from "cloudflare:test";
import { DateTime, Effect, Option, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { deviceIdentityOf } from "../src/directory/device-directory.ts";
import { Directory } from "../src/directory/directory.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { connectPhoneToolName } from "../src/pairing/connect-phone-tool-name.ts";
import { sha256Hex } from "../src/sha256-hex.ts";
import { useFakeClock } from "./fake-clock.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { nowSeconds, signedLogin } from "./mcp-connect-requests.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

let nextAddress = 1;

const newAddress = () => {
  nextAddress += 1;
  return `203.0.113.${nextAddress}`;
};

const loginOf = (telegramUserId: number, authDate = nowSeconds()) =>
  signedLogin({
    id: String(telegramUserId),
    first_name: "Owner",
    auth_date: String(authDate),
  });

const getPage = (params: URLSearchParams) =>
  sendToEdge(new Request(`https://agent.test/app/connect?${params}`));

const postPage = (params: URLSearchParams, address = newAddress()) =>
  sendToEdge(
    new Request("https://agent.test/app/connect", {
      method: "POST",
      headers: { "CF-Connecting-IP": address },
      body: params,
    })
  );

const pairRequest = (code: string, address = newAddress()) =>
  sendToEdge(
    new Request("https://agent.test/app/pair", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": address,
      },
      body: JSON.stringify({ code, deviceName: "iPhone" }),
    })
  );

const openInBillyPattern =
  /<a href="(?<link>billy:\/\/pair\?[^"]+)">Open in Billy<\/a>/u;

const targetOfPage = async (response: Response): Promise<PairingTarget> => {
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain("<svg");
  const link = openInBillyPattern.exec(html)?.groups?.["link"];
  const target = pairingTargetOfLink((link ?? "").replaceAll("&amp;", "&"));
  if (Option.isNone(target)) {
    throw new Error("The page has no pairing link");
  }
  return target.value;
};

const suspendOwner = (ownerId: string) =>
  env.DIRECTORY.prepare(
    "UPDATE owners SET status = 'suspended' WHERE owner_id = ?"
  )
    .bind(ownerId)
    .run();

const codeRowsOf = async (ownerId: string) => {
  const { results } = await env.DIRECTORY.prepare(
    "SELECT code_hash, expires_at FROM pairing_codes WHERE owner_id = ?"
  )
    .bind(ownerId)
    .all<{ code_hash: string; expires_at: string }>();
  return results;
};

const ownerOfPairedDevice = async (response: Response) => {
  expect(response.status).toBe(201);
  const { deviceId } = Schema.decodeUnknownSync(PairedDeviceSchema)(
    await response.json()
  );
  return Effect.runPromise(
    Directory.pipe(
      Effect.flatMap((directory) =>
        directory.findOwnerOnPrimary(deviceIdentityOf(deviceId))
      ),
      Effect.provide(Directory.layer(env.DIRECTORY))
    )
  );
};

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe("the Connect your phone button", () => {
  it("comes after the reply as a login_url button that code writes", async () => {
    await addOwner(585_001);
    scriptModel([
      { callTool: connectPhoneToolName, input: {} },
      { say: "Tap the button below." },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: 585_001, text: "connect my phone" })
    );
    await vi.waitFor(() =>
      expect(fakeTelegram.sent.length).toBeGreaterThanOrEqual(2)
    );

    const [reply, button] = fakeTelegram.sent;
    expect(reply?.body.text).toBe("Tap the button below.");
    expect(button?.body).toEqual({
      chat_id: 585_001,
      text: "Connect your phone",
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "Connect your phone",
              login_url: { url: "https://edge.test.example/app/connect" },
            },
          ],
        ],
      },
    });
  });

  it("does not come without a call of the tool", async () => {
    await addOwner(585_002);
    scriptModel([{ say: "Open the app." }]);

    await telegramWebhook(
      textUpdate({ fromUserId: 585_002, text: "connect my phone" })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));

    expect(fakeTelegram.sent[0]?.body.reply_markup).toBeUndefined();
  });
});

describe("the Connect your phone page", () => {
  it("shows a button on a GET and makes no code", async () => {
    const ownerId = await addOwner(585_010);

    const response = await getPage(await loginOf(585_010));

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Show the pairing code");
    expect(await codeRowsOf(ownerId)).toEqual([]);
  });

  it("shows a QR code and a link whose code pairs a Device to the Owner of the login", async () => {
    const ownerId = await addOwner(585_011);
    const before = DateTime.nowUnsafe();

    const target = await targetOfPage(await postPage(await loginOf(585_011)));

    expect(target.instanceUrl).toBe("https://agent.test");
    const [row] = await codeRowsOf(ownerId);
    expect(row?.code_hash).toBe(
      await Effect.runPromise(sha256Hex(target.code))
    );
    const lifetime =
      DateTime.toEpochMillis(DateTime.makeUnsafe(row?.expires_at ?? "")) -
      DateTime.toEpochMillis(before);
    expect(lifetime).toBeGreaterThan(9 * 60_000);
    expect(lifetime).toBeLessThanOrEqual(10 * 60_000 + 1000);
    expect(await ownerOfPairedDevice(await pairRequest(target.code))).toEqual(
      Option.some({ ownerId, status: "active" })
    );
  });

  it("gives a code that works once", async () => {
    await addOwner(585_012);
    const { code } = await targetOfPage(await postPage(await loginOf(585_012)));

    const first = await pairRequest(code);
    const second = await pairRequest(code);

    expect(first.status).toBe(201);
    expect(second.status).toBe(401);
  });

  it("gives a code that ends after 10 minutes", async () => {
    const ownerId = await addOwner(585_013);
    const { code } = await targetOfPage(await postPage(await loginOf(585_013)));
    await env.DIRECTORY.prepare(
      "UPDATE pairing_codes SET expires_at = '2026-01-01T00:10:00.000Z' WHERE owner_id = ?"
    )
      .bind(ownerId)
      .run();

    const answer = await pairRequest(code);

    expect(answer.status).toBe(401);
  });

  it("gives at most one code for one login", async () => {
    const ownerId = await addOwner(585_014);
    const params = await loginOf(585_014);

    const first = await postPage(params);
    const second = await postPage(params);
    const shouted = new URLSearchParams(params);
    shouted.set("hash", (params.get("hash") ?? "").toUpperCase());
    const third = await postPage(shouted);

    await targetOfPage(first);
    expect(second.status).toBe(403);
    expect(third.status).toBe(403);
    expect(await codeRowsOf(ownerId)).toHaveLength(1);
  });
});

describe("a forwarded button", () => {
  it("gives no code for this Owner to the login of another Telegram account", async () => {
    const ownerId = await addOwner(585_020);
    const otherOwnerId = await addOwner(585_021);

    const stranger = await loginOf(585_022);
    const strangerGet = await getPage(stranger);
    const strangerPost = await postPage(stranger);
    const otherOwnerTarget = await targetOfPage(
      await postPage(await loginOf(585_021))
    );

    expect(strangerGet.status).toBe(403);
    expect(strangerPost.status).toBe(403);
    expect(await codeRowsOf(ownerId)).toEqual([]);
    expect(
      await ownerOfPairedDevice(await pairRequest(otherOwnerTarget.code))
    ).toEqual(Option.some({ ownerId: otherOwnerId, status: "active" }));
  });

  it("refuses a login with a wrong signature, an old login, and a suspended Owner", async () => {
    const ownerId = await addOwner(585_023);
    const suspendedId = await addOwner(585_024);
    await suspendOwner(suspendedId);
    const forged = await signedLogin(
      { id: "585023", first_name: "Owner", auth_date: String(nowSeconds()) },
      "another-bot-token"
    );

    const answers = await Promise.all([
      postPage(forged),
      postPage(await loginOf(585_023, nowSeconds() - 11 * 60)),
      postPage(await loginOf(585_024)),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([403, 403, 403]);
    expect(await codeRowsOf(ownerId)).toEqual([]);
    expect(await codeRowsOf(suspendedId)).toEqual([]);
  });
});

describe("the abuse limits", () => {
  it("refuses too many code requests from one IP address", async () => {
    const ownerId = await addOwner(585_030);
    const address = newAddress();
    const logins = await Promise.all(
      Array.from({ length: 11 }, (_, index) =>
        loginOf(585_030, nowSeconds() - index)
      )
    );

    const answers = await Promise.all(
      logins.map((login) => postPage(login, address))
    );

    expect(answers.filter(({ status }) => status === 429)).toHaveLength(1);
    expect(await codeRowsOf(ownerId)).toHaveLength(10);
    const accepted = answers.find(({ status }) => status === 200);
    if (accepted === undefined) {
      throw new Error("No code request was accepted");
    }
    const firstCode = await targetOfPage(accepted);
    const paired = await pairRequest(firstCode.code, address);
    expect(paired.status).toBe(201);
  });

  it("refuses too many code requests for one Owner from many IP addresses", async () => {
    const ownerId = await addOwner(585_031);
    const logins = await Promise.all(
      Array.from({ length: 11 }, (_, index) =>
        loginOf(585_031, nowSeconds() - index)
      )
    );

    const answers = await Promise.all(logins.map((login) => postPage(login)));

    expect(answers.filter(({ status }) => status === 429)).toHaveLength(1);
    expect(await codeRowsOf(ownerId)).toHaveLength(10);
  });
});

describe("a suspended Owner", () => {
  it("gets no code even when the Owner is suspended after the login check", async () => {
    const ownerId = await addOwner(585_050);
    await suspendOwner(ownerId);

    const now = DateTime.nowUnsafe();
    const added = await Effect.runPromise(
      Directory.pipe(
        Effect.flatMap((directory) =>
          directory.addPairingCodeForProof({
            ownerId: OwnerIdSchema.make(ownerId),
            codeHash: "a".repeat(64),
            now: DateTime.formatIso(now),
            expiresAt: DateTime.formatIso(DateTime.add(now, { minutes: 10 })),
            proofHash: "b".repeat(64),
            proofExpiresAt: DateTime.formatIso(
              DateTime.add(now, { minutes: 12 })
            ),
          })
        ),
        Effect.provide(Directory.layer(env.DIRECTORY))
      )
    );

    expect(added).toBe(false);
    expect(await codeRowsOf(ownerId)).toEqual([]);
  });

  it("cannot pair a Device with a code made before the suspension", async () => {
    const ownerId = await addOwner(585_051);
    const { code } = await targetOfPage(await postPage(await loginOf(585_051)));
    await suspendOwner(ownerId);

    const answer = await pairRequest(code);

    expect(answer.status).toBe(401);
  });
});

describe("Forget of the Owner", () => {
  it("deletes the used login proofs of the Owner", async () => {
    const ownerId = await addOwner(585_040);
    await targetOfPage(await postPage(await loginOf(585_040)));
    const countOf = async () => {
      const row = await env.DIRECTORY.prepare(
        "SELECT count(*) AS count FROM used_owner_proofs WHERE owner_id = ?"
      )
        .bind(ownerId)
        .first<{ count: number }>();
      return row?.count;
    };
    expect(await countOf()).toBe(1);

    await Effect.runPromise(
      Directory.pipe(
        Effect.flatMap((directory) =>
          directory.forgetDevices(OwnerIdSchema.make(ownerId))
        ),
        Effect.provide(Directory.layer(env.DIRECTORY))
      )
    );

    expect(await countOf()).toBe(0);
  });
});
