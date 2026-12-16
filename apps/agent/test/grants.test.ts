import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { listGrantsToolName } from "../src/approval/list-grants-tool-name.ts";
import { grantTextReviewerInstructions } from "../src/auto-review/reviewer-instructions.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { deviceClient, rowsOf } from "./device-client.ts";
import {
  fakeMcpServer,
  fakeReviewerModel,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  reviewRequestsOf,
  scriptModel,
  scriptReviewer,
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
  expect(buttonsOfLastCard()).toContain(`Always for address ${anna}`);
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

const quietHoursOf = (ownerId: string) =>
  rowsOf<{ key: string }>(
    ownerId,
    "SELECT key FROM owner_preferences WHERE key = 'quiet_hours'"
  );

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

const askForList = async (userId: number) => {
  scriptModel([
    { callTool: listGrantsToolName, input: {} },
    { say: "Here it is." },
  ]);
  await say(
    userId,
    "what can you do without asking me?",
    fakeTelegram.sent.length
  );
  await vi.waitFor(
    () =>
      expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
        "Allowed without asking:"
      ),
    { timeout: 10_000 }
  );
  return {
    body: fakeTelegram.sent.at(-1)?.body,
    messageId: fakeTelegramMessageIdAt(fakeTelegram.sent.length - 1),
  };
};

const grantIdsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ id: string }>("SELECT created_from AS id FROM grants")
      .toArray()
      .map(({ id }) => id)
  );

describe("list and revoke of Grants in chat", { timeout: 60_000 }, () => {
  it("lists each live Grant with its uses and a Revoke button, and the next send after a press asks", async () => {
    const ownerId = await ownerWithGrant(693_001);
    await ask(693_001, "tell anna hi again", sendTo(anna, "hi again"));

    const listed = await askForList(693_001);
    expect(listed.body?.text).toContain(
      `Test server send_message for address ${anna}`
    );
    expect(listed.body?.text).toContain("used 1 time");
    const [grantId] = await grantIdsOf(ownerId);
    expect(JSON.stringify(listed.body?.reply_markup)).toContain(
      `undo:g${grantId}`
    );

    await press(693_001, `undo:g${grantId}`, listed.messageId);
    await vi.waitFor(async () => expect(await grantsOf(ownerId)).toEqual([]), {
      timeout: 10_000,
    });

    await ask(
      693_001,
      "tell anna see you at eight",
      sendTo(anna, "see you at eight")
    );
    expect(await pendingCount(ownerId)).toBe(1);
    expect(sentMessages()).toHaveLength(1);
  });

  it("keeps the Grant when the model names it in the undo tool", async () => {
    const ownerId = await ownerWithGrant(693_002);
    const [grantId] = await grantIdsOf(ownerId);

    scriptModel([
      {
        callTool: undoReceiptItemToolName,
        input: { itemId: `g${grantId}` },
      },
      { say: "It waits." },
    ]);
    await say(693_002, "stop allowing anna", fakeTelegram.sent.length);
    await vi.waitFor(async () => expect(await pendingCount(ownerId)).toBe(1), {
      timeout: 10_000,
    });
    const rows = await approvalsOf(ownerId);
    const waiting = rows.find((row) => row.state === "pending");
    scriptModel([{ say: "I could not." }]);
    await press(
      693_002,
      `approve:${waiting?.pending_approval_id}`,
      Number(waiting?.channel_message_id)
    );
    await vi.waitFor(
      () =>
        expect(fakeTelegram.sent.at(-1)?.body.text).toContain("I could not."),
      { timeout: 10_000 }
    );

    expect(await grantsOf(ownerId)).toHaveLength(1);
  });
});

describe("a Grant from an Always press", { timeout: 60_000 }, () => {
  it("sends once, stores one Grant, and queues the next send in Owner words with no card", async () => {
    const ownerId = await ownerWithGrant(692_001);
    expect(await grantsOf(ownerId)).toEqual([
      { target: `address ${anna}`, uses: 0 },
    ]);

    await ask(
      692_001,
      "tell anna see you at eight",
      sendTo(anna, "see you at eight")
    );

    expect(sentMessages()).toHaveLength(1);
    expect(await pendingCount(ownerId)).toBe(0);
    expect(await grantsOf(ownerId)).toEqual([
      { target: `address ${anna}`, uses: 1 },
    ]);
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain(`Sends in 20 s: `);
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain(`to "${anna}"`);
  });

  it("does not count covered sends toward the change limit of the run", async () => {
    const ownerId = await ownerWithGrant(692_101);
    const covered = (callId: number) => ({
      tool: callMcpToolToolName,
      input: {
        connection: testMcpCatalogId,
        tool: "send_message",
        arguments: { to: anna, text: `hi ${callId}` },
      },
    });
    scriptModel([
      {
        callTools: [
          covered(1),
          covered(2),
          covered(3),
          {
            tool: settingsToolName,
            input: { op: "quiet_hours", start: "00:00", end: "06:30" },
          },
        ],
      },
      { say: "Answered." },
    ]);

    await say(
      692_101,
      "tell anna hi 1, hi 2 and hi 3",
      fakeTelegram.sent.length
    );
    await vi.waitFor(
      () =>
        expect(
          fakeTelegram.sent.map(({ body }) => body.text).join("\n")
        ).toContain("Answered."),
      { timeout: 10_000 }
    );

    expect(await grantsOf(ownerId)).toEqual([
      { target: `address ${anna}`, uses: 3 },
    ]);
    expect(await pendingCount(ownerId)).toBe(0);
    expect(await quietHoursOf(ownerId)).toHaveLength(1);
  });

  it("queues a send whose text the model wrote when the review of the Grant text allows it", async () => {
    const ownerId = await ownerWithGrant(695_001);
    fakeReviewerModel.doGenerateCalls.length = 0;
    scriptReviewer([{ answer: "allow" }]);

    await ask(
      695_001,
      "tell anna that I will be late",
      sendTo(anna, "Sorry, I am running late.")
    );

    expect(await pendingCount(ownerId)).toBe(0);
    expect(await grantsOf(ownerId)).toEqual([
      { target: `address ${anna}`, uses: 1 },
    ]);
    expect(
      fakeReviewerModel.doGenerateCalls.map(({ prompt }) => prompt[0]?.content)
    ).toEqual([grantTextReviewerInstructions]);
    expect(reviewRequestsOf().at(-1)?.plannedCall.input).toMatchObject({
      arguments: { to: anna, text: "Sorry, I am running late." },
    });
  });

  it("asks with the reason of the Grant text review", async () => {
    const ownerId = await ownerWithGrant(695_002);
    fakeReviewerModel.doGenerateCalls.length = 0;
    scriptReviewer([{ answer: "ask", reason: "It adds a time." }]);

    await ask(
      695_002,
      "tell anna that I will be late",
      sendTo(anna, "I will be there at nine.")
    );

    expect(await pendingCount(ownerId)).toBe(1);
    expect(sentMessages()).toHaveLength(1);
    expect(await grantsOf(ownerId)).toEqual([
      { target: `address ${anna}`, uses: 0 },
    ]);
    expect(
      fakeReviewerModel.doGenerateCalls.map(({ prompt }) => prompt[0]?.content)
    ).toEqual([grantTextReviewerInstructions]);
    expect(fakeTelegram.sent.map(({ body }) => body.text).join("\n")).toContain(
      "Why this asks: It adds a time."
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

describe(
  'the "Allowed without asking" list of the app',
  { timeout: 60_000 },
  () => {
    it("lists the live Grant, revokes it once, and asks for the next send", async () => {
      const ownerId = await ownerWithGrant(694_001);
      const app = await deviceClient(ownerId);
      const { grants } = await app.grantsAfter({ _tag: "ReadGrants" });
      expect(grants).toMatchObject([
        { target: `address ${anna}`, tool: "send_message", uses: 0 },
      ]);
      const grantId = grants[0]?.grantId ?? "";
      const revoke = { _tag: "RevokeGrant", grantId } as const;

      expect(await app.grantsAfter(revoke)).toMatchObject({ grants: [] });
      expect(await app.grantsAfter(revoke)).toMatchObject({ grants: [] });

      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM journal_entries WHERE kind = 'GrantRevoked'"
        )
      ).toEqual([{ event_id: grantId }]);

      await ask(
        694_001,
        "tell anna see you at eight",
        sendTo(anna, "see you at eight")
      );
      expect(await pendingCount(ownerId)).toBe(1);
      expect(sentMessages()).toHaveLength(1);
    });
  }
);
