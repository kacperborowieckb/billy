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
  fakeGmailEachMailOfThreadWatch,
  fakeGmailNewMailWatch,
  fakeGmailNewMailWatchRequest,
  fakeGmailWatchOf,
  fakeGmailWatchRequest,
} from "../control/mcp-flow/fake-gmail-watch.ts";
import {
  createFakeGmailMailbox,
  fakeGmailTools,
} from "../control/mcp-flow/fake-gmail.ts";
import { gmailCatalogEntry } from "../control/mcp-flow/gmail-profile-entry.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { runBlockLabel } from "../src/personal-agent/context-labels.ts";
import { triggerToolName } from "../src/trigger/trigger-values.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  contextBlockOf,
  fakeMcpServer,
  fakeModel,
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
import { pendingCardOf, sentTexts, triggerRowOf } from "./trigger-flow.ts";
import { startAtNextWarsawMorning } from "./warsaw-morning.ts";

const multiTurnTimeout = { timeout: 90_000 };

const minuteMillis = 60_000;

const dayMillis = 24 * 60 * minuteMillis;

const pollMillis = (gmailCatalogEntry.pollSeconds ?? 0) * 1000;

const ben: FakeMailAddress = { name: "Ben Ode", address: "ben@example.com" };

let mails: readonly FakeMail[] = [];

const addMail = (
  mail: Pick<FakeMail, "id" | "threadId" | "from" | "labelIds">
) => {
  mails = [
    ...mails,
    {
      ...mail,
      to: [fakeGmailOwner],
      date: new Date().toISOString(),
      subject: `Mail ${mail.id}`,
      body: "The train is booked.",
    },
  ];
};

const mailArrives = (id: string, from: FakeMailAddress, threadId: string) =>
  addMail({ id, from, threadId, labelIds: ["INBOX", "UNREAD"] });

const ownerWrites = (
  id: string,
  threadId: string,
  label: "SENT" | "DRAFT" = "SENT"
) => addMail({ id, from: fakeGmailOwner, threadId, labelIds: [label] });

const searches = () =>
  fakeMcpServer.calls.filter(({ tool }) => tool === "search_threads");

const pollAfter = async (ownerId: string, millis = pollMillis) => {
  const before = await triggerRowOf(ownerId);
  const requests = fakeMcpServer.toolCallRequests;
  vi.setSystemTime(Date.now() + millis);
  await advanceUntil(async () => {
    const row = await triggerRowOf(ownerId);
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
  const row = await triggerRowOf(ownerId);
  expect(row).toMatchObject({ state: "active", last_failure: "failed" });
};

const cancelEverySchedule = (ownerId: string) =>
  sqlIn(ownerId, "UPDATE schedules SET state = 'cancelled'");

const startMailWatch = async (
  userId: number,
  request: string,
  input: ReturnType<typeof fakeGmailWatchOf>
) => {
  const ownerId = await ownerInWarsaw(userId);
  await setQuietHours(
    ownerId,
    localClockMinutesAgo(60),
    localClockMinutesAgo(30)
  );
  await cancelEverySchedule(ownerId);
  await env.MCP_HUB.getByName(ownerId).addConnection(
    gmailCatalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );
  scriptModel([
    gmailCall("search_threads", { query: "from:ana" }),
    { callTool: triggerToolName, input },
    { say: "Tap Start to watch." },
  ]);
  await say(userId, request, fakeTelegram.sent.length);
  const card = await pendingCardOf(ownerId);
  await pressApprove(userId, card);
  await advanceUntil(async () => {
    const row = await triggerRowOf(ownerId);
    expect(row?.last_checked_at).not.toBeNull();
  });
  await advanceUntil(() =>
    expect(sentTexts().at(-1)).toContain(`I watch "${input.label}" now`)
  );
  return { ownerId, card };
};

const watchingAna = async (userId: number) => {
  const input = fakeGmailWatchOf(ana);
  return {
    ...(await startMailWatch(userId, fakeGmailWatchRequest, input)),
    input,
  };
};

const fireKeysOf = async (ownerId: string) => {
  const rows = await sqlIn<{ fire_key: string }>(
    ownerId,
    "SELECT fire_key FROM trigger_fires ORDER BY rowid"
  );
  return rows.map(({ fire_key: key }) => key);
};

const lastMatchShownToModel = () => {
  const { prompt } = fakeModel.doGenerateCalls.at(-1) ?? { prompt: [] };
  return contextBlockOf(prompt, runBlockLabel);
};

const connectToMailbox = () => {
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
};

describe("a watch on the mail of one person", multiTurnTimeout, () => {
  beforeEach(connectToMailbox);
  useFakeClock();
  beforeEach(startAtNextWarsawMorning);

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

    expect(await fireKeysOf(ownerId)).toEqual(["answer-1", "answer-2"]);
    expect(searches().at(-1)?.arguments).toEqual(input.read.arguments);
  });

  it("tells a mail that came during failed polls once, after the first good poll", async () => {
    const { ownerId } = await watchingAna(1_065_002);

    mailArrives("answer-1", ana, fakeGmailThreadIds.trip);
    fakeMcpServer.beUnavailable(true);
    const sent = fakeTelegram.sent.length;
    vi.setSystemTime(Date.now() + pollMillis);
    await advanceUntil(async () =>
      expect(await triggerRowOf(ownerId)).toMatchObject({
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

describe("a watch on all new mail", multiTurnTimeout, () => {
  beforeEach(connectToMailbox);
  useFakeClock();
  beforeEach(startAtNextWarsawMorning);

  const threadId = "thread-with-ben";

  const ownerWroteTwice = () => {
    ownerWrites("question-1", threadId);
    ownerWrites("question-2", threadId);
  };

  it("fires for each mail of the thread when the Script takes them all", async () => {
    ownerWroteTwice();
    const { ownerId } = await startMailWatch(
      1_079_001,
      fakeGmailNewMailWatchRequest,
      fakeGmailEachMailOfThreadWatch
    );

    mailArrives("reply-1", ben, threadId);
    scriptModel([{ say: "One." }, { say: "Two." }, { say: "Three." }]);
    await pollAfter(ownerId);

    await advanceUntil(() => expect(sentTexts()).toContain("Three."));
    expect(await fireKeysOf(ownerId)).toEqual([
      "question-1",
      "question-2",
      "reply-1",
    ]);
  });

  it("fires once for a reply to mails of the Owner and gives the sender and the subject", async () => {
    ownerWroteTwice();
    const { ownerId } = await startMailWatch(
      1_079_002,
      fakeGmailNewMailWatchRequest,
      fakeGmailNewMailWatch
    );
    await pollTellsNothing(ownerId);

    mailArrives("reply-1", ben, threadId);
    await pollTells(ownerId, "Ben Ode wrote: Mail reply-1.");
    expect(lastMatchShownToModel()).toContain(
      "sender Ben Ode, subject Mail reply-1"
    );

    ownerWrites("question-3", threadId);
    ownerWrites("answer-draft", threadId, "DRAFT");
    await pollTellsNothing(ownerId);
    expect(await fireKeysOf(ownerId)).toEqual(["reply-1"]);
  });

  it("does not tell an old mail again when a new reply brings its thread back", async () => {
    const { ownerId } = await startMailWatch(
      1_079_003,
      fakeGmailNewMailWatchRequest,
      fakeGmailNewMailWatch
    );
    mailArrives("reply-1", ben, threadId);
    await pollTells(ownerId, "Ben Ode wrote: Mail reply-1.");

    await pollAfter(ownerId, 5 * dayMillis);
    mailArrives("reply-2", ben, threadId);
    await pollTells(ownerId, "Ben Ode wrote: Mail reply-2.");

    expect(await fireKeysOf(ownerId)).toEqual(["reply-1", "reply-2"]);
  });
});
