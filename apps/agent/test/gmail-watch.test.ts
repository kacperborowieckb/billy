import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  fakeGmailAna as ana,
  fakeGmailInbox,
  fakeGmailOwner,
  fakeGmailThreadIds,
} from "../control/mcp-flow/fake-gmail-inbox.ts";
import type {
  FakeMail,
  FakeMailAddress,
} from "../control/mcp-flow/fake-gmail-inbox.ts";
import {
  fakeGmailWatchOf,
  fakeGmailWatchRequest,
} from "../control/mcp-flow/fake-gmail-watch.ts";
import {
  createFakeGmailMailbox,
  fakeGmailTools,
} from "../control/mcp-flow/fake-gmail.ts";
import { gmailCatalogEntry } from "../control/mcp-flow/gmail-profile-entry.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { triggerToolName } from "../src/trigger/trigger-values.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { gmailCall, gmailCatalogId } from "./gmail-connection.ts";
import { approvalsOf, pressApprove, say } from "./mcp-approval-flow.ts";
import {
  countOf,
  localClockMinutesAgo,
  ownerInWarsaw,
  setQuietHours,
  sqlIn,
} from "./routine-flow.ts";
import { pendingCardOf, sentTexts } from "./trigger-flow.ts";

const multiTurnTimeout = { timeout: 90_000 };

const minuteMillis = 60_000;

const dayMillis = 24 * 60 * minuteMillis;

const pollMillis = (gmailCatalogEntry.pollSeconds ?? 0) * 1000;

const ben: FakeMailAddress = { name: "Ben Ode", address: "ben@example.com" };

let mails: readonly FakeMail[] = [];

const mailArrives = (id: string, from: FakeMailAddress, threadId: string) => {
  mails = [
    ...mails,
    {
      id,
      threadId,
      from,
      to: [fakeGmailOwner],
      date: new Date().toISOString(),
      subject: `Mail ${id}`,
      body: "The train is booked.",
      labelIds: ["INBOX", "UNREAD"],
    },
  ];
};

const searches = () =>
  fakeMcpServer.calls.filter(({ tool }) => tool === "search_threads");

const watchRowOf = async (ownerId: string) => {
  const [row] = await sqlIn<{
    state: string;
    next_poll_at: string | null;
    last_checked_at: string | null;
    last_failure: string | null;
  }>(
    ownerId,
    "SELECT state, next_poll_at, last_checked_at, last_failure FROM triggers"
  );
  return row;
};

const pollAfter = async (ownerId: string, millis = pollMillis) => {
  const before = await watchRowOf(ownerId);
  const requests = fakeMcpServer.toolCallRequests;
  vi.setSystemTime(Date.now() + millis);
  await advanceUntil(async () => {
    const row = await watchRowOf(ownerId);
    expect(row?.next_poll_at).not.toBe(before?.next_poll_at);
    expect(
      row?.last_checked_at !== before?.last_checked_at ||
        row?.last_failure !== null
    ).toBe(true);
    expect(fakeMcpServer.toolCallRequests).toBe(requests + 1);
  });
};

const pollTells = async (ownerId: string, alert: string) => {
  scriptModel([{ say: alert }]);
  await pollAfter(ownerId);
  await advanceUntil(() => expect(sentTexts()).toContain(alert));
};

const pollTellsNothing = async (ownerId: string) => {
  const sent = fakeTelegram.sent.length;
  const fires = await countOf(ownerId, "trigger_fires");
  await pollAfter(ownerId);
  expect(await countOf(ownerId, "trigger_fires")).toBe(fires);
  expect(sentTexts().slice(sent)).toEqual([]);
};

const limitedPollTellsNothing = async (ownerId: string) => {
  await pollTellsNothing(ownerId);
  const row = await watchRowOf(ownerId);
  expect(row).toMatchObject({ state: "active", last_failure: "failed" });
};

const watchingAna = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await setQuietHours(
    ownerId,
    localClockMinutesAgo(60),
    localClockMinutesAgo(30)
  );
  await env.MCP_HUB.getByName(ownerId).addConnection(
    gmailCatalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );
  const input = fakeGmailWatchOf(ana);
  scriptModel([
    gmailCall("search_threads", { query: "from:ana" }),
    { callTool: triggerToolName, input },
    { say: "Tap Start to watch." },
  ]);
  await say(userId, fakeGmailWatchRequest, fakeTelegram.sent.length);
  const card = await pendingCardOf(ownerId);
  await pressApprove(userId, card);
  await advanceUntil(async () => {
    const row = await watchRowOf(ownerId);
    expect(row?.last_checked_at).not.toBeNull();
  });
  await advanceUntil(() =>
    expect(sentTexts().at(-1)).toContain('I watch "Mail from Ana" now')
  );
  return { ownerId, card, input };
};

describe("a watch on the mail of one person", multiTurnTimeout, () => {
  beforeEach(() => {
    resetFakes();
    mails = fakeGmailInbox.map((mail) => ({
      ...mail,
      date: new Date(Date.parse(mail.date) - 30 * dayMillis).toISOString(),
    }));
    fakeMcpServer.speakModernEra(true);
    fakeMcpServer.useTools(fakeGmailTools);
    fakeMcpServer.answerWith((tool, args, params) =>
      createFakeGmailMailbox({ mails }).answerTool(tool, args, params)
    );
  });
  useFakeClock();

  it("starts with one tap and tells each new mail once", async () => {
    const { ownerId, card, input } = await watchingAna(1_065_001);

    expect(card.tool_name).toBe("start_watch");
    expect(card["owner_details"]).toContain(
      "It checks about every 30 minutes."
    );
    expect(await approvalsOf(ownerId)).toHaveLength(1);
    await pollTellsNothing(ownerId);

    mailArrives("answer-1", ana, fakeGmailThreadIds.trip);
    await pollTells(ownerId, "Ana answered.");
    await pollTellsNothing(ownerId);

    mailArrives("other-thread", ben, "thread-of-ben");
    mailArrives("other-answer", ben, fakeGmailThreadIds.trip);
    await pollTellsNothing(ownerId);

    mailArrives("answer-2", ana, fakeGmailThreadIds.trip);
    await pollTells(ownerId, "Ana wrote a second mail.");
    mails = mails.map((mail) => ({ ...mail, labelIds: [] }));
    await pollTellsNothing(ownerId);

    expect(
      await sqlIn(ownerId, "SELECT fire_key FROM trigger_fires ORDER BY rowid")
    ).toEqual([{ fire_key: "answer-1" }, { fire_key: "answer-2" }]);
    expect(searches().at(-1)?.arguments).toEqual(input.read.arguments);
  });

  it("tells a mail that came during failed polls once, after the first good poll", async () => {
    const { ownerId } = await watchingAna(1_065_002);

    mailArrives("answer-1", ana, fakeGmailThreadIds.trip);
    fakeMcpServer.beUnavailable(true);
    const sent = fakeTelegram.sent.length;
    vi.setSystemTime(Date.now() + pollMillis);
    await advanceUntil(async () =>
      expect(await watchRowOf(ownerId)).toMatchObject({
        state: "active",
        last_failure: "failed",
      })
    );
    expect(await countOf(ownerId, "trigger_fires")).toBe(0);
    expect(sentTexts().slice(sent)).toEqual([]);

    fakeMcpServer.beUnavailable(false);
    await pollTells(ownerId, "Ana answered.");
    await pollTellsNothing(ownerId);
  });

  it("keeps trying at a reached request limit, says so once after a day, and loses no mail", async () => {
    const { ownerId } = await watchingAna(1_065_003);
    const line = 'I could not check "Mail from Ana" since yesterday.';

    mailArrives("answer-1", ana, fakeGmailThreadIds.trip);
    fakeMcpServer.limitToolCalls(true);
    await limitedPollTellsNothing(ownerId);
    await limitedPollTellsNothing(ownerId);
    await pollAfter(ownerId, dayMillis);
    await advanceUntil(() =>
      expect(sentTexts().filter((text) => text.includes(line))).toHaveLength(1)
    );
    await pollAfter(ownerId);
    expect(sentTexts().filter((text) => text.includes(line))).toHaveLength(1);
    expect(await countOf(ownerId, "trigger_fires")).toBe(0);

    fakeMcpServer.limitToolCalls(false);
    await pollTells(ownerId, "Ana answered.");
    await pollTellsNothing(ownerId);
    expect(await countOf(ownerId, "trigger_fires")).toBe(1);
  });
});
