import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { failedStatus } from "../src/approval/approval-status.ts";
import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { toolGoneReason } from "../src/personal-agent/approved-call.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  fakeLastingTools,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const addMilk = { op: "add", text: "buy milk" };

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) => state.storage.sql.exec<Row>(query).toArray()
  );

const inboxIsEmpty = (ownerId: string) =>
  vi.waitFor(
    async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([]),
    { timeout: 10_000 }
  );

const say = async (userId: number, ownerId: string, text: string) => {
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore),
    { timeout: 10_000 }
  );
  await inboxIsEmpty(ownerId);
};

const openCardOf = async (ownerId: string) => {
  const [card] = await rowsOf<{
    pending_approval_id: string;
    channel_message_id: string;
  }>(ownerId, "SELECT * FROM pending_approvals WHERE state = 'pending'");
  return card;
};

const tapAndRead = async (userId: number, ownerId: string, action: string) => {
  const card = await openCardOf(ownerId);
  scriptModel([{ say: "That button is too old. Nothing changed." }]);
  const modelCalls = fakeModel.doGenerateCalls.length;
  await telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      data: `${action}:${card?.pending_approval_id}`,
      messageId: Number(card?.channel_message_id),
    })
  );
  await vi.waitFor(
    () => expect(fakeModel.doGenerateCalls.length).toBeGreaterThan(modelCalls),
    { timeout: 10_000 }
  );
  await inboxIsEmpty(ownerId);
  return JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
};

beforeEach(() => {
  resetFakes();
});

describe("A record from before a joined tool", { timeout: 30_000 }, () => {
  it("is a stored call that changes nothing after the tap, and tells the Owner that it does not work any more", async () => {
    const userId = 98_601;
    fakeLastingTools.add(notesToolName);
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([
      { callTool: notesToolName, input: addMilk },
      { say: "It waits for your tap." },
    ]);
    await say(userId, ownerId, "keep: buy milk");
    await rowsOf(
      ownerId,
      `UPDATE pending_approvals SET tool_name = 'capture_note', frozen_input = '{"text":"buy milk"}'`
    );

    const prompt = await tapAndRead(userId, ownerId, "approve");

    expect(await rowsOf(ownerId, "SELECT note_id FROM notes")).toEqual([]);
    expect(prompt).toContain(toolGoneReason);
    expect(JSON.stringify(fakeTelegram.edits)).toContain(
      failedStatus(toolGoneReason)
    );
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain("too old");
  });

  it("is an open button that changes nothing after the tap, and tells the Owner that it does not work any more", async () => {
    const userId = 98_602;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([
      {
        callTool: makeProposalToolName,
        input: {
          choices: [
            {
              name: "Keep it",
              actions: [{ tool: notesToolName, input: addMilk }],
            },
          ],
        },
      },
      { say: "Do you want it?" },
    ]);
    await say(userId, ownerId, "maybe milk");
    await rowsOf(
      ownerId,
      `UPDATE pending_approvals SET proposal = replace(replace(proposal, '"notes"', '"capture_note"'), '"op":"add",', '')`
    );
    const [stored] = await rowsOf<{ proposal: string }>(
      ownerId,
      "SELECT proposal FROM pending_approvals"
    );
    expect(stored?.proposal).toContain('"capture_note"');

    const prompt = await tapAndRead(userId, ownerId, "choose0");

    expect(await rowsOf(ownerId, "SELECT note_id FROM notes")).toEqual([]);
    expect(prompt).toContain(toolGoneReason);
    expect(JSON.stringify(fakeTelegram.edits)).toContain(
      "does not work any more"
    );
  });

  it("is a call in the history that does not break the next Turn", async () => {
    const userId = 98_603;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([
      { callTool: notesToolName, input: addMilk },
      { say: "Kept." },
    ]);
    await say(userId, ownerId, "keep: buy milk");
    await rowsOf(
      ownerId,
      `UPDATE conversation_messages SET message = replace(replace(message, '"notes"', '"capture_note"'), '"op":"add",', '')`
    );

    scriptModel([{ say: "You are welcome." }]);
    await say(userId, ownerId, "thanks");

    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      '"toolName":"capture_note","input":{"text":"buy milk"}'
    );
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("You are welcome.");
  });
});
