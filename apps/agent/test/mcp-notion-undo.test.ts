import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import type { FakeMcpTool } from "../control/fake-mcp-tools.ts";
import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-output.ts";
import { rowsOf } from "./device-client.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  mcpCallOf,
  ownerWithConnection,
  press,
} from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";
import { pressOldButton } from "./old-undo-button.ts";
import { withTold } from "./receipt-lines.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { seedUntrustedHistory } from "./untrusted-history.ts";

const pageId = "3f20509d-d76d-81a9-8a48-ebb7c86a786e";
const flatsSourceId = "f336d0bc-b841-465b-8045-024475c079dd";

const reviewedAnnotations: Readonly<Record<string, Record<string, boolean>>> = {
  "notion-create-pages": { readOnlyHint: false, destructiveHint: false },
  "notion-update-page": { readOnlyHint: false, destructiveHint: true },
  "notion-delete-pages": { readOnlyHint: false, destructiveHint: true },
};

const reviewedNotionTools: readonly FakeMcpTool[] = fakeNotionTools.map(
  (tool) => {
    const listed = notionCatalogEntry.tools.find(
      ({ name }) => name === tool.name
    );
    const annotations = reviewedAnnotations[tool.name];
    return listed?.pinnedDefinition === undefined || annotations === undefined
      ? tool
      : { name: tool.name, ...listed.pinnedDefinition, annotations };
  }
);

const fetchedTask = JSON.stringify({
  metadata: { type: "page" },
  title: "Pay rent",
  url: `https://www.notion.so/${pageId.replaceAll("-", "")}`,
  text: [
    `<page url="https://app.notion.com/p/${pageId}">`,
    "<ancestor-path>",
    '<parent-data-source url="collection://69a11776-0c3b-4f2e-9d6a-5b1c2e3f4a5b" name="Tasks"/>',
    "</ancestor-path>",
    "<properties>",
    '{"Name":"Pay rent","Status":"Todo","date:Due:start":"2026-12-13","date:Due:is_datetime":0}',
    "</properties>",
    "<content>Call the landlord.</content>",
    "</page>",
  ].join("\n"),
});

const notionAnswers: Readonly<Record<string, string>> = {
  "notion-create-pages": JSON.stringify({
    pages: [
      {
        id: pageId,
        url: `https://www.notion.so/${pageId.replaceAll("-", "")}`,
        properties: { title: "Flat on Odyńca 12" },
      },
    ],
  }),
  "notion-update-page": JSON.stringify({ page_id: pageId }),
  "notion-delete-pages": JSON.stringify({ trashed: [pageId] }),
  "notion-fetch": fetchedTask,
};

const answerAsNotion = (tool: string) => {
  const answer = notionAnswers[tool];
  return answer === undefined ? undefined : textResult(answer);
};

const notionCallOf = (tool: string, args: Record<string, unknown>) =>
  mcpCallOf(notionCatalogEntry.catalogId, tool, args);

const createFlat = notionCallOf("notion-create-pages", {
  parent: { data_source_id: `collection://${flatsSourceId}` },
  pages: [{ properties: { title: "Flat on Odyńca 12" } }],
});

const markDone = notionCallOf("notion-update-page", {
  page_id: pageId,
  command: "update_properties",
  properties: { Status: "Done", "date:Due:start": "2026-12-20" },
});

const markStatusDone = notionCallOf("notion-update-page", {
  page_id: pageId,
  command: "update_properties",
  properties: { Status: "Done" },
});

const undoFirst = {
  callTool: undoReceiptItemToolName,
  input: { itemId: "u1" },
};

const say = async (userId: number, text: string, reply: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(
    () => expect(fakeTelegram.sent.at(-1)?.body.text).toContain(reply),
    { timeout: 10_000 }
  );
};

const changeThenUndo = async (
  userId: number,
  change: ReturnType<typeof notionCallOf>
) => {
  scriptModel([change, { say: "Changed." }]);
  await say(userId, "change my Notion", "Changed.");
  scriptReviewer([{ answer: "allow" }]);
  scriptModel([undoFirst, { say: "Undone it." }]);
  await say(userId, "undo that", "Undone it.");
};

const callsTo = (...tools: string[]) =>
  fakeMcpServer.calls.filter(({ tool }) => tools.includes(tool));

beforeEach(() => {
  resetFakes();
  fakeMcpServer.useTools(reviewedNotionTools);
  fakeMcpServer.answerWith(answerAsNotion);
});

describe("an undoable Notion page write", { timeout: 60_000 }, () => {
  it("creates a page with no tap, and its Undo moves the page to the trash", async () => {
    const ownerId = await ownerWithConnection(
      100_912,
      notionCatalogEntry.catalogId
    );

    await changeThenUndo(100_912, createFlat);

    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(callsTo("notion-create-pages", "notion-delete-pages")).toEqual([
      { tool: "notion-create-pages", arguments: createFlat.input.arguments },
      {
        tool: "notion-delete-pages",
        arguments: { page_ids: [pageId], user_confirmed: true },
      },
    ]);
  });

  it("reads the old values before an update, and its Undo writes them back", async () => {
    const ownerId = await ownerWithConnection(
      100_913,
      notionCatalogEntry.catalogId
    );

    await changeThenUndo(100_913, markDone);

    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(
      callsTo("notion-fetch", "notion-update-page").map(
        ({ tool, arguments: args }) => ({
          tool,
          args,
        })
      )
    ).toEqual([
      { tool: "notion-fetch", args: { id: pageId } },
      { tool: "notion-update-page", args: markDone.input.arguments },
      {
        tool: "notion-update-page",
        args: {
          page_id: pageId,
          command: "update_properties",
          properties: { Status: "Todo", "date:Due:start": "2026-12-13" },
        },
      },
    ]);
  });

  it("asks for an update when code cannot read the old values", async () => {
    const ownerId = await ownerWithConnection(
      100_914,
      notionCatalogEntry.catalogId
    );
    fakeMcpServer.answerWith((tool) =>
      tool === "notion-fetch"
        ? textResult("Could not find page", true)
        : answerAsNotion(tool)
    );
    scriptModel([markDone, { say: "It waits." }]);

    await say(100_914, "mark rent done", "waits for your Approval");

    await vi.waitFor(async () =>
      expect(await approvalsOf(ownerId)).toHaveLength(1)
    );
    expect(callsTo("notion-update-page")).toEqual([]);
  });
});

const flatIn = (sourceId: string, title: string) =>
  notionCallOf("notion-create-pages", {
    parent: { data_source_id: sourceId },
    pages: [{ properties: { title } }],
  });

const pendingOf = async (ownerId: string) => {
  const approvals = await approvalsOf(ownerId);
  return approvals.filter(({ state }) => state === "pending");
};

const grantBoundsOf = (ownerId: string) =>
  rowsOf<{ target: string; bounds: string }>(
    ownerId,
    "SELECT target, bounds FROM grants WHERE revoked_at IS NULL"
  );

const outboxOf = (ownerId: string) =>
  rowsOf<{ send_id: number; state: string }>(
    ownerId,
    "SELECT send_id, state FROM outbox_sends ORDER BY send_id"
  );

const sendDueOutbox = async (ownerId: string) => {
  await rowsOf(
    ownerId,
    "UPDATE outbox_sends SET send_at = '2000-01-01T00:00:00.000Z'"
  );
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
};

interface CardChange {
  readonly call: ReturnType<typeof notionCallOf>;
  readonly done: string;
}

const alwaysFromCard = async (
  userId: number,
  ownerId: string,
  { call, done }: CardChange
) => {
  scriptModel([call, { say: "It waits." }]);
  await say(userId, "change my Notion", "waits for your Approval");
  const [card] = await pendingOf(ownerId);
  scriptModel([{ say: done }]);
  await press(
    userId,
    `always:${(card as ApprovalRow).pending_approval_id}`,
    Number((card as ApprovalRow).channel_message_id)
  );
  await vi.waitFor(() =>
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain(done)
  );
};

const queuedChange = async (
  userId: number,
  ownerId: string,
  call: ReturnType<typeof notionCallOf>
) => {
  scriptReviewer([{ answer: "allow" }]);
  scriptModel([call, { say: "It runs in 20 s." }]);
  await say(userId, "change my Notion again", "It runs in 20 s.");
  const message = fakeTelegram.sent.at(-1)?.body;
  const [send] = await outboxOf(ownerId);
  return {
    sendId: send?.send_id ?? 0,
    text: message?.text ?? "",
    buttons: message?.reply_markup?.inline_keyboard ?? [],
  };
};

describe("a Grant for Notion page creates", { timeout: 60_000 }, () => {
  it("is offered and stored for the parent of the create", async () => {
    const ownerId = await ownerWithConnection(
      100_915,
      notionCatalogEntry.catalogId
    );
    await seedUntrustedHistory(ownerId);
    scriptModel([
      flatIn(`collection://${flatsSourceId}`, "Flat A"),
      { say: "It waits." },
    ]);
    await say(100_915, "add Flat A to Flats", "waits for your Approval");
    const [card] = await pendingOf(ownerId);
    const cardButtons = JSON.stringify(
      fakeTelegram.sent.findLast(({ body }) => body.reply_markup !== undefined)
        ?.body.reply_markup
    );
    expect(cardButtons).toContain(
      `Always for parent ${flatsSourceId.replaceAll("-", "")}`
    );
    scriptModel([{ say: "Added Flat A." }]);
    await press(
      100_915,
      `always:${(card as ApprovalRow).pending_approval_id}`,
      Number((card as ApprovalRow).channel_message_id)
    );
    await vi.waitFor(() =>
      expect(fakeTelegram.sent.at(-1)?.body.text).toContain("Added Flat A.")
    );

    const flatsId = flatsSourceId.replaceAll("-", "");
    expect(await grantBoundsOf(ownerId)).toEqual([
      {
        target: `parent ${flatsId}`,
        bounds: JSON.stringify([
          {
            _tag: "Container",
            argument: "parent",
            label: "parent",
            id: flatsId,
          },
        ]),
      },
    ]);
  });
});

describe("a covered Notion change in the Outbox", { timeout: 60_000 }, () => {
  it("waits 20 s with no line and no button, and an undo after the send moves the page to the trash", async () => {
    const ownerId = await ownerWithConnection(
      100_916,
      notionCatalogEntry.catalogId
    );
    await seedUntrustedHistory(ownerId);
    await alwaysFromCard(100_916, ownerId, {
      call: flatIn(`collection://${flatsSourceId}`, "Flat A"),
      done: "Added Flat A.",
    });

    const queued = await queuedChange(
      100_916,
      ownerId,
      flatIn(flatsSourceId, "Flat B")
    );

    expect(queued).toMatchObject({
      text: withTold(
        "It runs in 20 s.",
        'I will add "Flat B" to Notion in 20 seconds.'
      ),
      buttons: [],
    });
    expect(callsTo("notion-create-pages")).toHaveLength(1);
    await sendDueOutbox(ownerId);
    expect(callsTo("notion-create-pages")).toHaveLength(2);
    const sentBeforeUndo = fakeTelegram.sent.length;
    await pressOldButton(100_916, `o${queued.sendId}`);

    await vi.waitFor(() =>
      expect(callsTo("notion-delete-pages")).toEqual([
        {
          tool: "notion-delete-pages",
          arguments: { page_ids: [pageId], user_confirmed: true },
        },
      ])
    );
    expect(fakeTelegram.sent).toHaveLength(sentBeforeUndo);
  });

  it("is stopped by an undo in words before the send, and the service gets no call", async () => {
    const ownerId = await ownerWithConnection(
      100_919,
      notionCatalogEntry.catalogId
    );
    await seedUntrustedHistory(ownerId);
    await alwaysFromCard(100_919, ownerId, {
      call: flatIn(`collection://${flatsSourceId}`, "Flat A"),
      done: "Added Flat A.",
    });
    const { sendId } = await queuedChange(
      100_919,
      ownerId,
      flatIn(flatsSourceId, "Flat B")
    );

    scriptModel([
      { callTool: undoReceiptItemToolName, input: { itemId: `o${sendId}` } },
      { say: "Stopped it." },
    ]);
    await say(100_919, "undo that", "Stopped it.");
    await sendDueOutbox(ownerId);

    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("Stopped it.");
    expect(await outboxOf(ownerId)).toEqual([
      { send_id: sendId, state: "cancelled" },
    ]);
    expect(callsTo("notion-create-pages")).toHaveLength(1);
  });

  it("fails a waiting row with no call after a Revoke, and tells it in a new message", async () => {
    const ownerId = await ownerWithConnection(
      100_917,
      notionCatalogEntry.catalogId
    );
    await seedUntrustedHistory(ownerId);
    await alwaysFromCard(100_917, ownerId, {
      call: flatIn(`collection://${flatsSourceId}`, "Flat A"),
      done: "Added Flat A.",
    });
    const queued = await queuedChange(
      100_917,
      ownerId,
      flatIn(flatsSourceId, "Flat B")
    );

    await rowsOf(
      ownerId,
      "UPDATE grants SET revoked_at = '2026-12-11T00:00:00.000Z'"
    );
    await sendDueOutbox(ownerId);

    expect(await outboxOf(ownerId)).toEqual([
      { send_id: queued.sendId, state: "failed" },
    ]);
    expect(fakeTelegram.sent.at(-1)?.body).toMatchObject({
      text: 'I could not add "Flat B" to Notion.',
    });
    expect(callsTo("notion-create-pages")).toHaveLength(1);
  });

  it("reads the old values right before the send of an update, and Undo writes them back", async () => {
    const ownerId = await ownerWithConnection(
      100_918,
      notionCatalogEntry.catalogId
    );
    await seedUntrustedHistory(ownerId);
    await alwaysFromCard(100_918, ownerId, {
      call: markStatusDone,
      done: "Marked it done.",
    });
    const fetchesBefore = callsTo("notion-fetch").length;

    const queued = await queuedChange(100_918, ownerId, markStatusDone);

    expect(callsTo("notion-update-page")).toHaveLength(1);
    await sendDueOutbox(ownerId);
    expect(callsTo("notion-fetch").length).toBeGreaterThan(fetchesBefore);
    expect(callsTo("notion-update-page")).toHaveLength(2);

    await pressOldButton(100_918, `o${queued.sendId}`);

    await vi.waitFor(() =>
      expect(callsTo("notion-update-page").at(-1)?.arguments).toEqual({
        page_id: pageId,
        command: "update_properties",
        properties: { Status: "Todo" },
      })
    );
  });
});
