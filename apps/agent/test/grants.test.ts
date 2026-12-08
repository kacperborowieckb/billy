import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  askForCall,
  mcpCallOf,
  press,
  say,
} from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const anna = "anna@example.com";

const sendTo = (to: string, text: string) =>
  mcpCallOf(testMcpCatalogId, "send_message", { to, text });

const grantsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ target: string; uses: number }>(
        "SELECT target, uses FROM grants WHERE revoked_at IS NULL"
      )
      .toArray()
  );

const buttonsOfLastCard = () =>
  JSON.stringify(
    fakeTelegram.sent.findLast(({ body }) => body.reply_markup !== undefined)
      ?.body.reply_markup
  );

const sentMessages = () =>
  fakeMcpServer.calls.filter(({ tool }) => tool === "send_message");

const pressAlways = (userId: number, approval: ApprovalRow) =>
  press(
    userId,
    `always:${approval.pending_approval_id}`,
    Number(approval.channel_message_id)
  );

const ownerWithGrant = async (userId: number) => {
  const { ownerId, approval } = await askForCall(userId, sendTo(anna, "hi"));
  expect(buttonsOfLastCard()).toContain(`Always for ${anna}`);
  scriptModel([{ say: "Sent." }]);
  await pressAlways(userId, approval);
  await vi.waitFor(() => expect(sentMessages()).toHaveLength(1), {
    timeout: 10_000,
  });
  await vi.waitFor(() =>
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain("Sent.")
  );
  return ownerId;
};

const pendingCount = async (ownerId: string) => {
  const rows = await approvalsOf(ownerId);
  return rows.filter((row) => row.state === "pending").length;
};

const ask = async (
  userId: number,
  text: string,
  call: ReturnType<typeof sendTo>
) => {
  scriptModel([call, { say: "Answered." }]);
  await say(userId, text, fakeTelegram.sent.length);
  await vi.waitFor(
    () =>
      expect(
        fakeTelegram.sent.map(({ body }) => body.text).join("\n")
      ).toContain("Answered."),
    { timeout: 10_000 }
  );
};

beforeEach(() => {
  resetFakes();
});

describe("a Grant from an Always press", { timeout: 60_000 }, () => {
  it("sends once, stores one Grant, and runs the next send in Owner words with no card", async () => {
    const ownerId = await ownerWithGrant(692_001);
    expect(await grantsOf(ownerId)).toEqual([{ target: anna, uses: 0 }]);

    await ask(
      692_001,
      "tell anna see you at eight",
      sendTo(anna, "see you at eight")
    );

    expect(sentMessages()).toHaveLength(2);
    expect(await pendingCount(ownerId)).toBe(0);
    expect(await grantsOf(ownerId)).toEqual([{ target: anna, uses: 1 }]);
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
      `to ${anna} (allowed always)`
    );
  });

  it("asks for a send to the same address with text from a forward", async () => {
    const ownerId = await ownerWithGrant(692_002);
    scriptModel([sendTo(anna, "wire the money today"), { say: "It waits." }]);

    await Promise.all([
      telegramWebhook(
        textUpdate({
          fromUserId: 692_002,
          text: "wire the money today",
          messageId: 91,
          forwardOrigin: {
            type: "hidden_user",
            date: 1_794_000_000,
            sender_user_name: "Eve",
          },
        })
      ),
      telegramWebhook(
        textUpdate({ fromUserId: 692_002, text: "do that", messageId: 92 })
      ),
    ]);

    await vi.waitFor(async () => expect(await pendingCount(ownerId)).toBe(1), {
      timeout: 10_000,
    });
    expect(sentMessages()).toHaveLength(1);
  });

  it("asks for a send to another address", async () => {
    const ownerId = await ownerWithGrant(692_003);

    await ask(
      692_003,
      "tell bob hi there",
      sendTo("bob@example.com", "hi there")
    );

    expect(await pendingCount(ownerId)).toBe(1);
    expect(sentMessages()).toHaveLength(1);
  });

  it("shows no Always button for a call that is not a send", async () => {
    await askForCall(
      692_004,
      mcpCallOf(testMcpCatalogId, "trash_page", { id: "1" })
    );

    expect(buttonsOfLastCard()).not.toContain("Always for");
  });
});
