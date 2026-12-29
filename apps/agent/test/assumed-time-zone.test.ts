import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Option } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AddInviteResponse,
  Claim,
  ClaimLink,
  InviteList,
} from "../src/edge/operator-contract.ts";
import { Journal } from "../src/journal/journal.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { dailyBriefOf } from "../src/schedule/brief.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { instantOfLocalDueTime } from "../src/time/local-due-time.ts";
import { localClockOf } from "../src/time/local-time.ts";
import { advanceUntil, passTime, useFakeClock } from "./fake-clock.ts";
import {
  fakeModel,
  fakeTelegram,
  instructionsAndContextOf,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { loginOf } from "./mcp-connect-requests.ts";
import {
  addOwner,
  pressUpdate,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const briefClock = "08:00";

const operatorPost = async <Answer>(path: string, body: unknown) => {
  const response = await sendToEdge(
    new Request(`https://agent.test${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.OPERATOR_TOKEN}` },
      body: JSON.stringify(body),
    })
  );
  expect(response.status).toBe(201);
  return await response.json<Answer>();
};

const operatorGet = async <Answer>(path: string) => {
  const response = await sendToEdge(
    new Request(`https://agent.test${path}`, {
      headers: { Authorization: `Bearer ${env.OPERATOR_TOKEN}` },
    })
  );
  return await response.json<Answer>();
};

const tap = async (telegramUserId: number, link: string) => {
  const start = new URL(link).searchParams.get("start") ?? "";
  const data = start.startsWith("claim_")
    ? start.replace("claim_", "claim:")
    : `join:${start}`;
  await telegramWebhook(
    pressUpdate({ fromUserId: telegramUserId, data, messageId: 9001 })
  );
  await advanceUntil(() => expect(fakeTelegram.sent).toHaveLength(1));
};

const claimWith = async (telegramUserId: number, body: unknown) => {
  const { link } = await operatorPost<ClaimLink>("/operator/claim", body);
  await tap(telegramUserId, link);
  const claim = await operatorGet<Claim>("/operator/claim");
  if (claim.state !== "claimed") {
    throw new Error(`Nobody claimed the Instance: ${claim.state}`);
  }
  return claim.ownerId;
};

const joinWithInvite = async (telegramUserId: number) => {
  const { link, inviteId } = await operatorPost<AddInviteResponse>(
    "/operator/invites",
    { friendLabel: "Robin", inviterName: "Alex" }
  );
  await tap(telegramUserId, link);
  const { invites } = await operatorGet<InviteList>("/operator/invites");
  const ownerId = invites.find(
    (listed) => listed.inviteId === inviteId
  )?.ownerId;
  if (typeof ownerId !== "string") {
    throw new TypeError("The friend did not join");
  }
  return ownerId;
};

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const guess = async (ownerId: string, timeZone: string) => {
  const agent = await agentOf(ownerId);
  using timeZones = await agent.timeZones();
  await timeZones.guess(timeZone);
};

const storedZoneOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (agent) =>
    agent.runtime.runPromise(
      OwnerPreferences.pipe(
        Effect.flatMap((preferences) => preferences.readRaw("time_zone")),
        Effect.map(
          Option.match({
            onNone: () => null,
            onSome: ({ value, source }) => ({
              zone: JSON.parse(value) as string,
              source,
            }),
          })
        )
      )
    )
  );

const briefOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (agent) =>
    agent.runtime.runPromise(
      Effect.gen(function* briefOfEffect() {
        const brief = yield* dailyBriefOf({
          schedules: yield* Schedules,
          journal: yield* Journal,
        });
        return Option.match(brief, {
          onNone: () => null,
          onSome: ({ nextDueAt, repeat }) =>
            repeat === undefined
              ? null
              : {
                  zone: DateTime.zoneToString(repeat.timeZone),
                  localDue: localClockOf(nextDueAt, repeat.timeZone),
                },
        });
      })
    )
  );

const remindersOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_agent, state) =>
    Object.fromEntries(
      state.storage.sql
        .exec<{ text: string; next_due_at: string }>(
          "SELECT text, next_due_at FROM schedules WHERE action = 'send_text'"
        )
        .toArray()
        .map((row) => [row.text, row.next_due_at])
    )
  );

const dueInstantIn = (local: string, zone: string) =>
  DateTime.formatIso(
    Option.getOrThrow(
      instantOfLocalDueTime(local, DateTime.zoneMakeNamedUnsafe(zone))
    )
  );

const openConnectPage = async (
  telegramUserId: number,
  ownerId: string,
  timezone?: unknown
) => {
  const request: Parameters<typeof sendToEdge>[0] = new Request(
    `https://agent.test/mcp/connect?${await loginOf(telegramUserId, ownerId)}`
  );
  Object.defineProperty(request, "cf", { value: { timezone } });
  const response = await sendToEdge(request);
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain("Continue");
  expect(html).not.toContain("<script");
};

const say = async (telegramUserId: number, text: string) => {
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(textUpdate({ fromUserId: telegramUserId, text }));
  await advanceUntil(() =>
    expect(fakeTelegram.sent).toHaveLength(sentBefore + 1)
  );
};

const ownerSaysZone = async (telegramUserId: number, timeZone: string) => {
  scriptModel([
    {
      callTool: settingsToolName,
      input: { op: "time_zone", timeZone },
    },
    { say: "Set" },
  ]);
  await say(telegramUserId, `my time zone is ${timeZone}`);
};

const chattingOwner = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  scriptModel([{ say: "hey" }]);
  await say(telegramUserId, "hi");
  resetFakes();
  return ownerId;
};

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const firstTurnContext = async (telegramUserId: number) => {
  await say(telegramUserId, "hi");
  return instructionsAndContextOf(fakeModel.doGenerateCalls[0]?.prompt ?? []);
};

useFakeClock();

beforeEach(async () => {
  resetFakes();
  await env.DIRECTORY.batch(
    ["first_owner_claim", "invites", "channel_identities", "owners"].map(
      (table) => env.DIRECTORY.prepare(`DELETE FROM ${table}`)
    )
  );
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const request = new Request(input, init);
    return request.url.endsWith("/getMe")
      ? Promise.resolve(
          Response.json({ ok: true, result: { username: "billy_test_bot" } })
        )
      : fakeTelegram.fetch(request);
  });
});

describe("The time zone that a new Owner starts with", () => {
  it("is the zone of the computer that made the claim link", async () => {
    const ownerId = await claimWith(203_001, { timeZone: "europe/warsaw" });

    expect(await storedZoneOf(ownerId)).toEqual({
      zone: "Europe/Warsaw",
      source: "guess",
    });
    expect(await briefOf(ownerId)).toEqual({
      zone: "Europe/Warsaw",
      localDue: briefClock,
    });
    expect(await firstTurnContext(203_001)).toContain(
      "The time zone of the Owner: Europe/Warsaw."
    );
  });

  it.each([
    ["no zone", {}],
    ["an unknown zone", { timeZone: "Mars/Olympus" }],
    ["a zone that is no text", { timeZone: 7 }],
  ])("is not known after a claim link with %s", async (_case, body) => {
    const ownerId = await claimWith(203_002, body);

    expect(await storedZoneOf(ownerId)).toBeNull();
    const context = await firstTurnContext(203_002);
    expect(context).toContain("The time zone of the Owner is not known.");
    expect(context).toContain("one short question for their city");
  });

  it("is the zone of the Owner who invited them", async () => {
    const inviterId = await addOwner(203_003);
    await guess(inviterId, "America/New_York");

    const friendId = await joinWithInvite(203_004);

    expect(await storedZoneOf(friendId)).toEqual({
      zone: "America/New_York",
      source: "guess",
    });
    expect(await firstTurnContext(203_004)).toContain(
      "The time zone of the Owner: America/New_York."
    );
  });

  it("is not known when the Owner who invited them has none", async () => {
    await addOwner(203_005);

    const friendId = await joinWithInvite(203_006);

    expect(await storedZoneOf(friendId)).toBeNull();
    expect(await firstTurnContext(203_006)).toContain(
      "The time zone of the Owner is not known."
    );
  });
});

describe("The time zone of the connection that opens the Connect page", () => {
  it("replaces a guess, moves the Brief, and gives one line", async () => {
    const ownerId = await chattingOwner(203_010);
    await guess(ownerId, "Europe/Warsaw");

    await openConnectPage(203_010, ownerId, "America/New_York");
    await advanceUntil(() => expect(sentTexts()).toHaveLength(1));
    await openConnectPage(203_010, ownerId, "Asia/Tokyo");
    await passTime(3000);

    expect(await storedZoneOf(ownerId)).toEqual({
      zone: "America/New_York",
      source: "connection",
    });
    expect(await briefOf(ownerId)).toEqual({
      zone: "America/New_York",
      localDue: briefClock,
    });
    expect(sentTexts()).toEqual([
      expect.stringMatching(
        /^looks like you're on America\/New_York time, so it's \d{2}:\d{2} for you .*tell me your city$/u
      ),
    ]);
  });

  it("confirms an equal guess with no line, so a later connection changes nothing", async () => {
    const ownerId = await chattingOwner(203_011);
    await guess(ownerId, "Europe/Warsaw");

    await openConnectPage(203_011, ownerId, "Europe/Warsaw");
    await openConnectPage(203_011, ownerId, "Asia/Tokyo");
    await passTime(3000);

    expect(await storedZoneOf(ownerId)).toEqual({
      zone: "Europe/Warsaw",
      source: "connection",
    });
    expect(sentTexts()).toEqual([]);
  });

  it("never replaces a zone that the Owner stated, also when they repeated the guess", async () => {
    const ownerId = await chattingOwner(203_012);
    await guess(ownerId, "Europe/Warsaw");
    await ownerSaysZone(203_012, "Europe/Warsaw");

    await openConnectPage(203_012, ownerId, "Asia/Tokyo");
    await passTime(3000);

    expect(await storedZoneOf(ownerId)).toEqual({
      zone: "Europe/Warsaw",
      source: "owner",
    });
    expect(await briefOf(ownerId)).toMatchObject({ zone: "Europe/Warsaw" });
    expect(sentTexts()).toEqual(["Set"]);
  });

  it("never replaces a zone that was stored before zones had a guess", async () => {
    const ownerId = await chattingOwner(203_013);
    await runInDurableObject(await agentOf(ownerId), (_agent, state) => {
      state.storage.sql.exec(
        `INSERT INTO owner_preferences (key, value, source_event_id, changed_at) VALUES ('time_zone', '"Europe/Warsaw"', 'earlier', '2026-12-01T00:00:00.000Z')`
      );
    });

    await openConnectPage(203_013, ownerId, "Asia/Tokyo");
    await guess(ownerId, "Asia/Tokyo");
    await passTime(3000);

    expect(await storedZoneOf(ownerId)).toEqual({
      zone: "Europe/Warsaw",
      source: "owner",
    });
    expect(sentTexts()).toEqual([]);
  });

  it.each([
    ["no zone", undefined],
    ["an unknown zone", "Mars/Olympus"],
    ["a zone that is no text", 7],
  ])("changes nothing when it has %s", async (_case, timezone) => {
    const ownerId = await chattingOwner(203_014);
    await guess(ownerId, "Europe/Warsaw");

    await openConnectPage(203_014, ownerId, timezone);
    await passTime(3000);

    expect(await storedZoneOf(ownerId)).toEqual({
      zone: "Europe/Warsaw",
      source: "guess",
    });
    expect(sentTexts()).toEqual([]);
  });

  it.each([
    [
      "a Connect page",
      (telegramUserId: number, ownerId: string) =>
        openConnectPage(telegramUserId, ownerId, "America/New_York"),
    ],
    [
      "the words of the Owner",
      (telegramUserId: number) =>
        ownerSaysZone(telegramUserId, "America/New_York"),
    ],
  ])(
    "keeps the local time of a one-time Reminder when %s replaces a guess, and the instant of one that was set from now",
    async (_case, correctZone) => {
      const ownerId = await chattingOwner(203_016);
      await guess(ownerId, "Europe/Warsaw");
      const now = DateTime.setZoneNamedUnsafe(
        DateTime.nowUnsafe(),
        "Europe/Warsaw"
      );
      const inTwoDays = DateTime.formatIsoDate(DateTime.add(now, { days: 2 }));
      const inTwoHours = DateTime.formatIsoZoned(
        DateTime.add(now, { hours: 2 })
      ).slice(0, 16);
      scriptModel([
        {
          callTool: schedulesToolName,
          input: {
            op: "set",
            action: { _tag: "SendText", text: "Call mum" },
            localDueTime: `${inTwoDays}T18:00`,
          },
        },
        {
          callTool: schedulesToolName,
          input: {
            op: "set",
            action: { _tag: "SendText", text: "Take the cake out" },
            localDueTime: inTwoHours,
            fromNow: true,
          },
        },
        { say: "Both set" },
      ]);
      await say(203_016, "call mum in two days at 18, cake in 2 hours");

      await correctZone(203_016, ownerId);
      await advanceUntil(async () =>
        expect(await storedZoneOf(ownerId)).toMatchObject({
          zone: "America/New_York",
        })
      );

      expect(await remindersOf(ownerId)).toEqual({
        "Call mum": dueInstantIn(`${inTwoDays}T18:00`, "America/New_York"),
        "Take the cake out": dueInstantIn(inTwoHours, "Europe/Warsaw"),
      });
    }
  );

  it("is not stored when the Owner has no zone", async () => {
    const ownerId = await chattingOwner(203_015);

    await openConnectPage(203_015, ownerId, "Europe/Warsaw");
    await passTime(3000);

    expect(await storedZoneOf(ownerId)).toBeNull();
  });
});
