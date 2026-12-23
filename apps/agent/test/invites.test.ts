import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { telegramIdentity } from "../src/channels/telegram/telegram-identity.ts";
import { Directory } from "../src/directory/directory.ts";
import type {
  AddInviteResponse,
  InviteList,
} from "../src/edge/operator-contract.ts";
import { Journal } from "../src/journal/journal.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { sha256Hex } from "../src/sha256-hex.ts";
import { everyToolSet } from "./every-tool-set.ts";
import { advanceUntil, passTime, useFakeClock } from "./fake-clock.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { itInOneLimitWindow } from "./limit-window.ts";
import {
  addOwner,
  pressUpdate,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const refusedText = "this link doesn't work, ask for a new one";
const alreadyInText = "you're already in, just text me";
const welcomeText = "hey, i'm billy. Alex invited you";
const inviteLifetimeMillis = 7 * 24 * 60 * 60 * 1000;
const welcomeMessageId = 9001;

type InviteRoute =
  | "GET /operator/invites"
  | "POST /operator/invites"
  | "POST /operator/invites/cancel";

const operatorRequest = (
  route: InviteRoute,
  body?: unknown,
  token: string = env.OPERATOR_TOKEN
) => {
  const [method = "", path = ""] = route.split(" ");
  return sendToEdge(
    new Request(`https://agent.test${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  );
};

const invite = async (friendLabel = "Robin") => {
  const response = await operatorRequest("POST /operator/invites", {
    friendLabel,
    inviterName: "Alex",
  });
  expect(response.status).toBe(201);
  const added = await response.json<AddInviteResponse>();
  const code = new URL(added.link).searchParams.get("start") ?? "";
  return { ...added, code };
};

const listedInvites = async () => {
  const response = await operatorRequest("GET /operator/invites");
  const { invites } = await response.json<InviteList>();
  return invites;
};

const listedInvite = async (inviteId: string) => {
  const invites = await listedInvites();
  return invites.find((listed) => listed.inviteId === inviteId);
};

const cancelStatus = async (inviteId: string) => {
  const response = await operatorRequest("POST /operator/invites/cancel", {
    inviteId,
  });
  return response.status;
};

const open = (fromUserId: number, code: string) =>
  telegramWebhook(textUpdate({ fromUserId, text: `/start ${code}` }));

const openElevenTimes = (fromUserId: number) =>
  Promise.all(Array.from({ length: 11 }, () => open(fromUserId, "wrong")));

const tap = (fromUserId: number, code: string) =>
  telegramWebhook(
    pressUpdate({
      fromUserId,
      data: `join:${code}`,
      messageId: welcomeMessageId,
    })
  );

const ownersIn = async () => {
  const row = await env.DIRECTORY.prepare(
    "SELECT (SELECT COUNT(*) FROM owners) AS owners, (SELECT COUNT(*) FROM channel_identities) AS identities"
  ).first<{ owners: number; identities: number }>();
  return row;
};

const sentTo = (telegramUserId: number) =>
  fakeTelegram.sent
    .filter(({ body }) => body.chat_id === telegramUserId)
    .map(({ body }) => body.text);

const waitForOneAnswerTo = (telegramUserId: number) =>
  advanceUntil(() => expect(sentTo(telegramUserId)).toHaveLength(1));

const receivedEventsOf = async (ownerId: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) =>
      instance.runtime.runPromise(
        Journal.pipe(
          Effect.flatMap((journal) => journal.readOfKind("EventReceived"))
        )
      )
  );

useFakeClock();

beforeEach(() => {
  resetFakes();
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const request = new Request(input, init);
    return request.url.endsWith("/getMe")
      ? Promise.resolve(
          Response.json({ ok: true, result: { username: "billy_test_bot" } })
        )
      : fakeTelegram.fetch(request);
  });
});

describe("The Operator's invites", () => {
  it("makes a Telegram link and stores only the hash of its code", async () => {
    const added = await invite();

    expect(added.link).toBe(
      `https://t.me/billy_test_bot?start=${encodeURIComponent(added.code)}`
    );
    expect(added.code).toMatch(/^[\w-]{43}$/u);
    const { results } = await env.DIRECTORY.prepare(
      "SELECT * FROM invites"
    ).all();
    expect(JSON.stringify(results)).not.toContain(added.code);
    expect(JSON.stringify(await listedInvites())).not.toMatch(
      new RegExp(`${added.code}|hash`, "u")
    );
  });

  it("refuses each route without the Operator token", async () => {
    const { inviteId } = await invite();
    const answers = await Promise.all([
      operatorRequest("GET /operator/invites", undefined, "wrong"),
      operatorRequest(
        "POST /operator/invites",
        { friendLabel: "Robin", inviterName: "Alex" },
        "wrong"
      ),
      operatorRequest("POST /operator/invites/cancel", { inviteId }, "wrong"),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([401, 401, 401]);
    expect(await listedInvite(inviteId)).toMatchObject({ state: "waiting" });
  });

  it("refuses an invite with no friend label", async () => {
    const response = await operatorRequest("POST /operator/invites", {
      friendLabel: " ",
      inviterName: "Alex",
    });

    expect(response.status).toBe(400);
  });

  it("makes no invite when Telegram does not name the bot", async () => {
    const before = await listedInvites();
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));

    const response = await operatorRequest("POST /operator/invites", {
      friendLabel: "Robin",
      inviterName: "Alex",
    });

    expect(response.status).toBe(502);
    expect(await listedInvites()).toEqual(before);
  });

  it("gives Billy's chat no tool for invites", async () => {
    const names = Object.values(await everyToolSet()).flatMap(Object.keys);

    expect(names.filter((name) => /invite/iu.test(name))).toEqual([]);
  });
});

describe("A friend opens an invite link", () => {
  it("shows the welcome with one button and adds nothing before the tap", async () => {
    const { code, inviteId } = await invite();
    const before = await ownersIn();

    await open(201_001, code);
    await passTime(3000);

    expect(fakeTelegram.sent.map(({ body }) => body)).toEqual([
      {
        chat_id: 201_001,
        text: welcomeText,
        reply_markup: {
          inline_keyboard: [
            [{ text: "Let's go", callback_data: `join:${code}` }],
          ],
        },
      },
    ]);
    expect(await ownersIn()).toEqual(before);
    expect(await listedInvite(inviteId)).toMatchObject({
      state: "waiting",
      ownerId: null,
    });
    expect(fakeModel.doGenerateCalls).toEqual([]);
  });

  it("adds one Owner on a double tap and starts one onboarding Turn", async () => {
    scriptModel([{ say: "Where do you live?" }]);
    const { code, inviteId } = await invite();
    const before = await ownersIn();

    await Promise.all([tap(201_002, code), tap(201_002, code)]);
    await advanceUntil(() =>
      expect(sentTo(201_002)).toEqual(["Where do you live?"])
    );
    await tap(201_002, code);
    await passTime(3000);

    expect(await ownersIn()).toEqual({
      owners: (before?.owners ?? 0) + 1,
      identities: (before?.identities ?? 0) + 1,
    });
    const listed = await listedInvite(inviteId);
    expect(listed).toMatchObject({ state: "joined", friendLabel: "Robin" });
    expect(await receivedEventsOf(listed?.ownerId ?? "")).toHaveLength(1);
    expect(sentTo(201_002)).toEqual(["Where do you live?"]);
    expect(fakeModel.doGenerateCalls).toHaveLength(1);
    expect(JSON.stringify(fakeModel.doGenerateCalls[0]?.prompt)).toContain(
      "Onboarding: the Owner has not set up these topics with you yet"
    );
    expect(fakeTelegram.pressAnswers).toHaveLength(3);
  });

  it("starts the onboarding when Telegram sends the tap again after a lost start", async () => {
    scriptModel([{ say: "Where do you live?" }]);
    const { code } = await invite();
    await Effect.runPromise(
      Effect.gen(function* joinWithNoStart() {
        const directory = yield* Directory;
        return yield* directory.joinWithInvite({
          codeHash: yield* sha256Hex(code),
          channelIdentity: telegramIdentity(201_003),
          now: DateTime.formatIso(yield* DateTime.now),
        });
      }).pipe(Effect.provide(Directory.layer(env.DIRECTORY)))
    );

    await tap(201_003, code);

    await advanceUntil(() =>
      expect(sentTo(201_003)).toEqual(["Where do you live?"])
    );
  });

  it("lets only one of two people use one link at the same time", async () => {
    const { code, inviteId } = await invite();
    const before = await ownersIn();

    await Promise.all([tap(201_004, code), tap(201_005, code)]);
    await Promise.all([201_004, 201_005].map(waitForOneAnswerTo));

    expect(await ownersIn()).toEqual({
      owners: (before?.owners ?? 0) + 1,
      identities: (before?.identities ?? 0) + 1,
    });
    expect(await listedInvite(inviteId)).toMatchObject({ state: "joined" });
    const refused = [201_004, 201_005].filter((userId) =>
      sentTo(userId).includes(refusedText)
    );
    expect(refused).toHaveLength(1);
  });

  it("refuses a used, a cancelled, and a wrong link and adds nothing", async () => {
    const used = await invite();
    await tap(201_006, used.code);
    await waitForOneAnswerTo(201_006);
    const cancelled = await invite();
    expect(await cancelStatus(cancelled.inviteId)).toBe(200);
    const before = await ownersIn();

    await Promise.all(
      [used.code, cancelled.code, "wrong"].flatMap((code) => [
        open(201_007, code),
        tap(201_007, code),
      ])
    );

    expect(sentTo(201_007)).toEqual(
      Array.from({ length: 6 }, () => refusedText)
    );
    expect(await ownersIn()).toEqual(before);
    expect(await listedInvite(cancelled.inviteId)).toMatchObject({
      state: "cancelled",
    });
  });

  it("works until 7 days have passed, and not after", async () => {
    const { code, inviteId } = await invite();
    const before = await ownersIn();
    const madeAt = Date.now();

    vi.setSystemTime(madeAt + inviteLifetimeMillis - 60_000);
    await open(201_008, code);
    vi.setSystemTime(madeAt + inviteLifetimeMillis + 60_000);
    await open(201_008, code);
    await tap(201_008, code);

    expect(sentTo(201_008)).toEqual([welcomeText, refusedText, refusedText]);
    expect(await ownersIn()).toEqual(before);
    expect(await listedInvite(inviteId)).toMatchObject({ state: "expired" });
  });

  it("tells an existing Owner that they are in and keeps the link unused", async () => {
    const ownerId = await addOwner(201_009);
    const { code, inviteId } = await invite();

    await open(201_009, code);
    await tap(201_009, code);
    await passTime(3000);

    expect(sentTo(201_009)).toEqual([alreadyInText, alreadyInText]);
    expect(await listedInvite(inviteId)).toMatchObject({ state: "waiting" });
    expect(await receivedEventsOf(ownerId)).toEqual([]);
    expect(fakeModel.doGenerateCalls).toEqual([]);
  });

  it("gives a suspended Owner no answer and keeps the link unused", async () => {
    const ownerId = await addOwner(201_010);
    await env.DIRECTORY.prepare(
      "UPDATE owners SET status = 'suspended' WHERE owner_id = ?"
    )
      .bind(ownerId)
      .run();
    const { code, inviteId } = await invite();

    await open(201_010, code);
    await tap(201_010, code);

    expect(fakeTelegram.sent).toEqual([]);
    expect(await listedInvite(inviteId)).toMatchObject({ state: "waiting" });
  });

  it("gives a person with no link no answer", async () => {
    const before = await ownersIn();

    await telegramWebhook(textUpdate({ fromUserId: 201_011, text: "/start" }));
    await telegramWebhook(textUpdate({ fromUserId: 201_011, text: "hello" }));

    expect(fakeTelegram.sent).toEqual([]);
    expect(await ownersIn()).toEqual(before);
  });
});

describe("The limit of invite answers", () => {
  itInOneLimitWindow(
    "stops after 10 answers a minute for a stranger and never for an Owner",
    "PAIRING_RATE_LIMIT",
    async () => {
      await addOwner(201_014);

      await openElevenTimes(201_013);
      await openElevenTimes(201_014);

      expect(sentTo(201_013)).toEqual(
        Array.from({ length: 10 }, () => refusedText)
      );
      expect(sentTo(201_014)).toEqual(
        Array.from({ length: 11 }, () => alreadyInText)
      );
    }
  );
});

describe("The Operator cancels an invite", () => {
  it("keeps an invite that a friend used, and refuses an unknown one", async () => {
    const { code, inviteId } = await invite();
    await tap(201_012, code);
    await waitForOneAnswerTo(201_012);

    expect(await cancelStatus(inviteId)).toBe(409);
    expect(await cancelStatus("unknown")).toBe(404);
    expect(await listedInvite(inviteId)).toMatchObject({ state: "joined" });
  });
});
