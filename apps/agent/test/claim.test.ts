import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { telegramIdentity } from "../src/channels/telegram/telegram-identity.ts";
import { claimDirectory } from "../src/directory/claim-directory.ts";
import { Directory } from "../src/directory/directory.ts";
import type {
  AddInviteResponse,
  Claim,
  ClaimLink,
} from "../src/edge/operator-contract.ts";
import { Journal } from "../src/journal/journal.ts";
import { onboardingQuestion } from "../src/onboarding/onboarding-question.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { reactToolName } from "../src/personal-agent/react-tool.ts";
import { sha256Hex } from "../src/sha256-hex.ts";
import { everyToolSet } from "./every-tool-set.ts";
import { advanceUntil, passTime, useFakeClock } from "./fake-clock.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  addOwner,
  pressUpdate,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const refusedText = "this link doesn't work, ask for a new one";
const alreadyInText = "you're already in, just text me";
const welcomeText =
  "hey, i'm billy. a goal, a chore, a thing you've been putting off for weeks, just say it and i'll take it from there\n\ni'll text you first when it matters, and ask before anything i can't undo";
const claimLifetimeMillis = 7 * 24 * 60 * 60 * 1000;
const welcomeMessageId = 9001;

const operatorRequest = (
  route: string,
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

const claimLink = async () => {
  const response = await operatorRequest("POST /operator/claim");
  expect(response.status).toBe(201);
  const made = await response.json<ClaimLink>();
  const start = new URL(made.link).searchParams.get("start") ?? "";
  return { ...made, start, code: start.replace(/^claim_/u, "") };
};

const readClaim = async () => {
  const response = await operatorRequest("GET /operator/claim");
  expect(response.status).toBe(200);
  return await response.json<Claim>();
};

const firstOwnerId = async () => {
  const claim = await readClaim();
  if (claim.state !== "claimed") {
    throw new Error(`Nobody claimed the Instance: ${claim.state}`);
  }
  return claim.ownerId;
};

const open = (fromUserId: number, start: string) =>
  telegramWebhook(textUpdate({ fromUserId, text: `/start ${start}` }));

const tapUpdate = (fromUserId: number, code: string) =>
  pressUpdate({
    fromUserId,
    data: `claim:${code}`,
    messageId: welcomeMessageId,
  });

const tap = (fromUserId: number, code: string) =>
  telegramWebhook(tapUpdate(fromUserId, code));

const write = (fromUserId: number, text: string) =>
  telegramWebhook(textUpdate({ fromUserId, text }));

const directoryRows = async (table: string) => {
  const { results } = await env.DIRECTORY.prepare(
    `SELECT * FROM ${table}`
  ).all();
  return results;
};

const ownerCount = async () => {
  const [owners, identities] = await Promise.all(
    ["owners", "channel_identities"].map(directoryRows)
  );
  return { owners: owners?.length, identities: identities?.length };
};

const noOwner = { owners: 0, identities: 0 };
const oneOwner = { owners: 1, identities: 1 };

const sentTo = (telegramUserId: number) =>
  fakeTelegram.sent
    .filter(({ body }) => body.chat_id === telegramUserId)
    .map(({ body }) => body.text);

const waitForTexts = (telegramUserId: number, texts: readonly string[]) =>
  advanceUntil(() => expect(sentTo(telegramUserId)).toEqual(texts));

const waitForFirstMessageState = (state: "sent" | "failed") =>
  advanceUntil(async () =>
    expect(await readClaim()).toMatchObject({ firstMessage: { state } })
  );

const journalOf = async (ownerId: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) =>
      instance.runtime.runPromise(
        Journal.pipe(Effect.flatMap((journal) => journal.read))
      )
  );

const claimWithNoStart = (telegramUserId: number, code: string) =>
  Effect.runPromise(
    Effect.gen(function* claimWithNoStartEffect() {
      const directory = yield* Directory;
      return yield* directory.joinWithClaim({
        codeHash: yield* sha256Hex(code),
        channelIdentity: telegramIdentity(telegramUserId),
        now: DateTime.formatIso(yield* DateTime.now),
      });
    }).pipe(Effect.provide(Directory.layer(env.DIRECTORY)))
  );

const afterFirstRead = (
  database: D1Database,
  act: () => Promise<unknown>
): D1Database => {
  let isFirstRead = true;
  const actOnce = async () => {
    if (isFirstRead) {
      isFirstRead = false;
      await act();
    }
  };
  const watched = <Target extends object>(target: Target): Target =>
    new Proxy(target, {
      get: (object, name) => {
        const member: unknown = Reflect.get(object, name);
        if (typeof member !== "function") {
          return member;
        }
        return (...given: unknown[]) => {
          const result: unknown = Reflect.apply(member, object, given);
          if (result instanceof Promise) {
            return result.then(async (rows: unknown) => {
              await actOnce();
              return rows;
            });
          }
          return watched(result as object);
        };
      },
    });
  return watched(database);
};

const claimStatusWhileActing = (act: () => Promise<unknown>) =>
  Effect.runPromise(
    Effect.gen(function* claimStatusWhileActingEffect() {
      const now = DateTime.formatIso(yield* DateTime.now);
      return yield* claimDirectory(
        afterFirstRead(env.DIRECTORY, act)
      ).claimStatus(now);
    })
  );

const emptyTheDirectory = () =>
  env.DIRECTORY.batch(
    ["first_owner_claim", "invites", "channel_identities", "owners"].map(
      (table) => env.DIRECTORY.prepare(`DELETE FROM ${table}`)
    )
  );

useFakeClock();

beforeEach(async () => {
  resetFakes();
  await emptyTheDirectory();
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const request = new Request(input, init);
    return request.url.endsWith("/getMe")
      ? Promise.resolve(
          Response.json({ ok: true, result: { username: "billy_test_bot" } })
        )
      : fakeTelegram.fetch(request);
  });
});

describe("The Operator's claim link", () => {
  it("is a Telegram link, and the Directory holds only the hash of its code", async () => {
    expect(await readClaim()).toEqual({ state: "no_link" });

    const { link, code, expiresAt } = await claimLink();

    expect(link).toBe(`https://t.me/billy_test_bot?start=claim_${code}`);
    expect(code).toMatch(/^[\w-]{43}$/u);
    expect(await directoryRows("first_owner_claim")).toMatchObject([
      { code_hash: await Effect.runPromise(sha256Hex(code)), owner_id: null },
    ]);
    expect(
      JSON.stringify(await directoryRows("first_owner_claim"))
    ).not.toContain(code);
    expect(await readClaim()).toEqual({ state: "waiting", expiresAt });
  });

  it("needs the Operator token on each route", async () => {
    const answers = await Promise.all([
      operatorRequest("POST /operator/claim", undefined, "wrong"),
      operatorRequest("GET /operator/claim", undefined, "wrong"),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([401, 401]);
    expect(await readClaim()).toEqual({ state: "no_link" });
  });

  it("does not exist when Telegram does not name the bot", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));

    const response = await operatorRequest("POST /operator/claim");

    expect(response.status).toBe(502);
    expect(await readClaim()).toEqual({ state: "no_link" });
  });

  it("is refused on an Instance that has an Owner", async () => {
    await addOwner(202_001);

    const response = await operatorRequest("POST /operator/claim");

    expect(response.status).toBe(409);
    expect(await directoryRows("first_owner_claim")).toEqual([]);
    expect(await readClaim()).toEqual({ state: "owned_without_claim" });
  });

  it("has no tool in Billy's chat", async () => {
    const names = Object.values(await everyToolSet()).flatMap(Object.keys);

    expect(names.filter((name) => /claim/iu.test(name))).toEqual([]);
  });
});

describe("A person opens the claim link", () => {
  it("shows a welcome that names no inviter, and adds nobody before the tap", async () => {
    const { start, code } = await claimLink();

    await open(202_002, start);
    await passTime(3000);

    expect(fakeTelegram.sent.map(({ body }) => body)).toEqual([
      {
        chat_id: 202_002,
        text: welcomeText,
        reply_markup: {
          inline_keyboard: [
            [{ text: "Let's go", callback_data: `claim:${code}` }],
          ],
        },
      },
    ]);
    expect(await ownerCount()).toEqual(noOwner);
    expect(await readClaim()).toMatchObject({ state: "waiting" });
    expect(fakeModel.doGenerateCalls).toEqual([]);
  });

  it("makes the first Owner and sends the first message once, also when Telegram repeats the update", async () => {
    const releaseSends = fakeTelegram.holdSends();
    const { code } = await claimLink();
    const update = tapUpdate(202_003, code);

    await Promise.all([telegramWebhook(update), telegramWebhook(update)]);
    expect(await readClaim()).toMatchObject({
      state: "claimed",
      firstMessage: { state: "waiting" },
    });
    releaseSends();
    await waitForTexts(202_003, [onboardingQuestion]);
    await telegramWebhook(update);
    await passTime(3000);

    expect(sentTo(202_003)).toEqual([onboardingQuestion]);
    expect(await ownerCount()).toEqual(oneOwner);
    expect(fakeModel.doGenerateCalls).toEqual([]);
    expect(await readClaim()).toEqual({
      state: "claimed",
      ownerId: await firstOwnerId(),
      firstMessage: { state: "sent" },
    });
  });

  it("keeps the code out of the Journal and the model", async () => {
    const { start, code } = await claimLink();
    await open(202_004, start);
    await tap(202_004, code);
    await waitForFirstMessageState("sent");

    await open(202_004, start);
    await write(202_004, "hello");
    await advanceUntil(() => expect(fakeModel.doGenerateCalls).toHaveLength(1));

    const journal = await journalOf(await firstOwnerId());
    expect(journal.length).toBeGreaterThan(0);
    expect(JSON.stringify(journal)).not.toContain(code);
    expect(
      JSON.stringify(fakeModel.doGenerateCalls.map(({ prompt }) => prompt))
    ).not.toContain(code);
  });

  it("starts the onboarding when Telegram sends the tap again after a lost start", async () => {
    const { code } = await claimLink();
    await claimWithNoStart(202_005, code);
    expect(await readClaim()).toMatchObject({
      state: "claimed",
      firstMessage: { state: "waiting" },
    });

    await tap(202_005, code);

    await waitForTexts(202_005, [onboardingQuestion]);
  });

  it("gives one Owner when two people tap at the same time", async () => {
    const { code } = await claimLink();
    const people = [202_006, 202_007];

    await Promise.all(people.map((person) => tap(person, code)));
    await waitForFirstMessageState("sent");

    expect(await ownerCount()).toEqual(oneOwner);
    expect(people.flatMap(sentTo).toSorted()).toEqual([
      refusedText,
      onboardingQuestion,
    ]);
  });
});

describe("The state of the claim", () => {
  it("never names an Owner without a claim when the tap comes during the read", async () => {
    const { code } = await claimLink();

    const status = await claimStatusWhileActing(() =>
      claimWithNoStart(202_030, code)
    );

    expect(await ownerCount()).toEqual(oneOwner);
    expect(status).toMatchObject({ state: "claimed" });
  });
});

describe("A claim link that does not work", () => {
  it("adds nobody after its use, and the Owner hears that they are in", async () => {
    const { start, code } = await claimLink();
    await tap(202_008, code);
    await waitForFirstMessageState("sent");
    const [firstText = ""] = sentTo(202_008);

    await open(202_009, start);
    await tap(202_009, code);
    await open(202_008, start);

    expect(sentTo(202_009)).toEqual([refusedText, refusedText]);
    expect(sentTo(202_008)).toEqual([firstText, alreadyInText]);
    expect(await ownerCount()).toEqual(oneOwner);
  });

  it("adds nobody after 7 days, and a new link works", async () => {
    const { start, code } = await claimLink();
    const madeAt = Date.now();

    vi.setSystemTime(madeAt + claimLifetimeMillis - 60_000);
    await open(202_010, start);
    vi.setSystemTime(madeAt + claimLifetimeMillis + 60_000);
    await open(202_010, start);
    await tap(202_010, code);

    expect(sentTo(202_010)).toEqual([welcomeText, refusedText, refusedText]);
    expect(await ownerCount()).toEqual(noOwner);
    expect(await readClaim()).toMatchObject({ state: "expired" });
    const { code: newCode } = await claimLink();
    await tap(202_010, newCode);
    expect(await ownerCount()).toEqual(oneOwner);
  });

  it("adds nobody after a new link replaced it", async () => {
    const lost = await claimLink();
    const { code } = await claimLink();

    await open(202_011, lost.start);
    await tap(202_011, lost.code);

    expect(sentTo(202_011)).toEqual([refusedText, refusedText]);
    expect(await ownerCount()).toEqual(noOwner);
    await tap(202_011, code);
    expect(await ownerCount()).toEqual(oneOwner);
  });

  it("adds nobody on an Instance that got an Owner another way", async () => {
    const { start, code } = await claimLink();
    await addOwner(202_012);

    await open(202_013, start);
    await tap(202_013, code);

    expect(sentTo(202_013)).toEqual([refusedText, refusedText]);
    expect(await ownerCount()).toEqual(oneOwner);
    expect(await readClaim()).toEqual({ state: "owned_without_claim" });
  });

  it("is not an invite, and an invite code is not a claim", async () => {
    const claim = await claimLink();
    const response = await operatorRequest("POST /operator/invites", {
      friendLabel: "Robin",
      inviterName: "Alex",
    });
    const { link } = await response.json<AddInviteResponse>();
    const inviteCode = new URL(link).searchParams.get("start") ?? "";

    await open(202_014, claim.code);
    await open(202_014, `claim_${inviteCode}`);
    await tap(202_014, inviteCode);

    expect(sentTo(202_014)).toEqual([refusedText, refusedText, refusedText]);
    expect(await ownerCount()).toEqual(noOwner);
  });
});

describe("The first Owner", () => {
  it("cannot be removed as a friend", async () => {
    const { code } = await claimLink();
    await tap(202_015, code);
    await waitForFirstMessageState("sent");
    const ownerId = await firstOwnerId();

    const list = await operatorRequest("GET /operator/invites");
    const removals = await Promise.all(
      [ownerId, code, await Effect.runPromise(sha256Hex(code)), "1"].map(
        (inviteId) =>
          operatorRequest("POST /operator/invites/remove", { inviteId })
      )
    );

    expect(await list.json()).toEqual({ invites: [] });
    expect(removals.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
    expect(await directoryRows("owners")).toMatchObject([
      { owner_id: ownerId, status: "active" },
    ]);
    expect(await directoryRows("owner_removals")).toEqual([]);
  });
});

describe("The state of the first message", () => {
  it("names the failure, and is sent after Billy answers a later message", async () => {
    fakeTelegram.answerWith("refuse");
    const { code } = await claimLink();

    await tap(202_016, code);
    await waitForFirstMessageState("failed");

    expect(await readClaim()).toMatchObject({
      state: "claimed",
      firstMessage: {
        state: "failed",
        failure: { turnKind: "reply", failureKind: "send_failed" },
      },
    });
    fakeTelegram.answerWith("confirm");
    scriptModel([{ say: "i am here" }]);
    await write(202_016, "are you there?");
    await waitForFirstMessageState("sent");
    expect(sentTo(202_016).at(-1)).toBe("i am here");
  });

  it("does not count a reaction as a message", async () => {
    fakeTelegram.answerWith("refuse");
    const { code } = await claimLink();
    await tap(202_017, code);
    await waitForFirstMessageState("failed");
    fakeTelegram.answerWith("confirm");
    scriptModel([{ callTool: reactToolName, input: { emoji: "👍" } }]);

    await write(202_017, "hello?");
    await advanceUntil(() => expect(fakeTelegram.reactions).toHaveLength(1));
    await waitForFirstMessageState("failed");

    expect(await readClaim()).toMatchObject({
      firstMessage: { state: "failed", failure: null },
    });
  });
});
