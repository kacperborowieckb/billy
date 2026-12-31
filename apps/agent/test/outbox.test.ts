import { abortAllDurableObjects, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import {
  alreadySentPressNotice,
  notSentPressNotice,
} from "../src/personal-agent/undo-press.ts";
import { rowsOf } from "./device-client.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  askForCall,
  mcpCallOf,
  press,
  say,
} from "./mcp-approval-flow.ts";
import { turnsEnd } from "./turns-end.ts";

const anna = "anna@example.com";

const longAgo = "2000-01-01T00:00:00.000Z";

interface OutboxRow extends Record<string, SqlStorageValue> {
  send_id: number;
  state: string;
  queued_at: string;
  send_at: string;
}

const sendTo = (to: string, text: string) =>
  mcpCallOf(testMcpCatalogId, "send_message", { to, text });

const sentTexts = () =>
  fakeMcpServer.calls
    .filter(({ tool }) => tool === "send_message")
    .map(({ arguments: args }) => (args as { readonly text?: string }).text);

const waitFor = <Value>(check: () => Value | Promise<Value>) =>
  vi.waitFor(check, { timeout: 10_000 });

const outboxOf = (ownerId: string) =>
  rowsOf<OutboxRow>(ownerId, "SELECT * FROM outbox_sends ORDER BY send_id");

const stateOf = async (ownerId: string) => {
  const [send] = await outboxOf(ownerId);
  return send?.state;
};

const alarmTimesOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), async (instance) => {
    const schedules = await instance.listSchedules();
    return schedules
      .filter((schedule) => schedule.callback === "fireDueSchedules")
      .map((schedule) => schedule.time);
  });

const makeDue = (ownerId: string) =>
  rowsOf(ownerId, `UPDATE outbox_sends SET send_at = '${longAgo}'`);

const fireAlarm = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );

const ownerWithGrant = async (userId: number) => {
  const { ownerId, approval } = await askForCall(userId, sendTo(anna, "hi"));
  scriptModel([{ say: "Sent." }]);
  await press(
    userId,
    `always:${approval.pending_approval_id}`,
    Number(approval.channel_message_id)
  );
  await waitFor(() =>
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain("Sent.")
  );
  return ownerId;
};

const queuedSend = async (userId: number) => {
  const ownerId = await ownerWithGrant(userId);
  scriptModel([
    sendTo(anna, "see you at eight"),
    { say: "It goes out in 20 s." },
  ]);
  await say(userId, "tell anna see you at eight", fakeTelegram.sent.length);
  await waitFor(() =>
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
      "It goes out in 20 s."
    )
  );
  await turnsEnd(ownerId);
  const [send] = await outboxOf(ownerId);
  return {
    ownerId,
    sendId: send?.send_id ?? 0,
    message: fakeTelegram.sent.at(-1)?.body,
    messageId: fakeTelegramMessageIdAt(fakeTelegram.sent.length - 1),
  };
};

const lastEditText = () => fakeTelegram.edits.at(-1)?.body.text ?? "";

beforeEach(() => {
  resetFakes();
});

describe("the Outbox of sends under a Grant", { timeout: 60_000 }, () => {
  it("holds the send for 20 s with Undo, then sends it once", async () => {
    const { ownerId, sendId, message } = await queuedSend(669_001);

    expect(sentTexts()).toEqual(["hi"]);
    const [send] = await outboxOf(ownerId);
    expect(send?.state).toBe("waiting");
    expect(
      Date.parse(send?.send_at ?? "") - Date.parse(send?.queued_at ?? "")
    ).toBe(20_000);
    expect(await alarmTimesOf(ownerId)).toContain(
      Math.ceil(Date.parse(send?.send_at ?? "") / 1000)
    );
    expect(message?.text).toContain(`Sends in 20 s: `);
    expect(message?.text).toContain(`to "${anna}"`);
    expect(JSON.stringify(message?.reply_markup)).toContain(`undo:o${sendId}`);

    await makeDue(ownerId);
    await fireAlarm(ownerId);
    await fireAlarm(ownerId);

    expect(sentTexts()).toEqual(["hi", "see you at eight"]);
    expect(await stateOf(ownerId)).toBe("sent");
    await waitFor(() => expect(lastEditText()).toContain(`to "${anna}"`));
    expect(lastEditText()).toMatch(/^Sent: |\nSent: /u);
    expect(
      JSON.stringify(fakeTelegram.edits.at(-1)?.body.reply_markup)
    ).not.toContain(`undo:o${sendId}`);
  });

  it("cancels the send on Undo within 20 s, and the service gets no call", async () => {
    const { ownerId, sendId, messageId } = await queuedSend(669_002);
    const callsBefore = fakeMcpServer.toolCallRequests;

    await press(669_002, `undo:o${sendId}`, messageId);
    await waitFor(async () => expect(await stateOf(ownerId)).toBe("cancelled"));
    await waitFor(() =>
      expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(notSentPressNotice)
    );
    await waitFor(() => expect(lastEditText()).toContain("Not sent: "));

    await makeDue(ownerId);
    await fireAlarm(ownerId);

    expect(fakeMcpServer.toolCallRequests).toBe(callsBefore);
    expect(sentTexts()).toEqual(["hi"]);
    expect(
      await rowsOf(
        ownerId,
        "SELECT kind FROM journal_entries WHERE kind = 'OutboxSendCancelled'"
      )
    ).toHaveLength(1);
  });

  it("says Already sent on Undo after the send and changes nothing", async () => {
    const { ownerId, sendId, messageId } = await queuedSend(669_003);
    await makeDue(ownerId);
    await fireAlarm(ownerId);

    await press(669_003, `undo:o${sendId}`, messageId);
    await waitFor(() =>
      expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(
        alreadySentPressNotice
      )
    );

    expect(await stateOf(ownerId)).toBe("sent");
    expect(sentTexts()).toEqual(["hi", "see you at eight"]);
  });

  it("still sends once after a restart during the 20 s", async () => {
    const { ownerId } = await queuedSend(669_004);

    await abortAllDurableObjects();
    await makeDue(ownerId);
    await fireAlarm(ownerId);
    await fireAlarm(ownerId);

    expect(await stateOf(ownerId)).toBe("sent");
    expect(sentTexts()).toEqual(["hi", "see you at eight"]);
  });

  it("gives unconfirmed and no second send after a reset during the call", async () => {
    const { ownerId } = await queuedSend(669_005);
    const callsBefore = fakeMcpServer.toolCallRequests;
    const release = fakeMcpServer.holdToolCalls();
    await makeDue(ownerId);

    const interrupted = fireAlarm(ownerId).catch(() => null);
    await waitFor(() =>
      expect(fakeMcpServer.toolCallRequests).toBe(callsBefore + 1)
    );
    expect(await stateOf(ownerId)).toBe("sending");
    await abortAllDurableObjects();
    release();
    await interrupted;

    await rowsOf(ownerId, `UPDATE outbox_sends SET claimed_at = '${longAgo}'`);
    await fireAlarm(ownerId);
    await fireAlarm(ownerId);

    expect(await stateOf(ownerId)).toBe("unconfirmed");
    expect(fakeMcpServer.toolCallRequests).toBe(callsBefore + 1);
    await waitFor(() =>
      expect(lastEditText()).toContain("I cannot confirm that this went out: ")
    );
  });

  it("gives unconfirmed when the result has no id at the path of the Outcome declaration", async () => {
    const { ownerId } = await queuedSend(669_007);
    fakeMcpServer.answerWith((tool) =>
      tool === "send_message" ? textResult("Message accepted") : undefined
    );
    await makeDue(ownerId);
    await fireAlarm(ownerId);
    await fireAlarm(ownerId);

    expect(sentTexts()).toEqual(["hi", "see you at eight"]);
    expect(await stateOf(ownerId)).toBe("unconfirmed");
    await waitFor(() =>
      expect(lastEditText()).toContain("I cannot confirm that this went out: ")
    );
    expect(lastEditText()).not.toMatch(/^Sent: |\nSent: /u);
  });

  it("gives failed when the result has the failure shape of the Outcome declaration", async () => {
    const { ownerId } = await queuedSend(669_008);
    fakeMcpServer.answerWith((tool) =>
      tool === "send_message"
        ? textResult(JSON.stringify({ id: "message-9", error: "rate limited" }))
        : undefined
    );
    await makeDue(ownerId);
    await fireAlarm(ownerId);
    await fireAlarm(ownerId);

    expect(await stateOf(ownerId)).toBe("failed");
    await waitFor(() =>
      expect(lastEditText()).toContain("Not sent, it failed: ")
    );
  });

  it("sends once when a second alarm runs during the call", async () => {
    const { ownerId } = await queuedSend(669_006);
    const callsBefore = fakeMcpServer.toolCallRequests;
    const release = fakeMcpServer.holdToolCalls();
    await makeDue(ownerId);

    const first = fireAlarm(ownerId);
    await waitFor(() =>
      expect(fakeMcpServer.toolCallRequests).toBe(callsBefore + 1)
    );
    await rowsOf(ownerId, `UPDATE outbox_sends SET claimed_at = '${longAgo}'`);
    await fireAlarm(ownerId);
    expect(await stateOf(ownerId)).toBe("sending");
    release();
    await first;

    expect(await stateOf(ownerId)).toBe("sent");
    expect(fakeMcpServer.toolCallRequests).toBe(callsBefore + 1);
    expect(sentTexts()).toEqual(["hi", "see you at eight"]);
  });
});
