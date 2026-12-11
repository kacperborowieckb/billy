import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import type { FakeMcpTool } from "../control/fake-mcp-tools.ts";
import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  fakeUntappedTools,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import {
  approvalsOf,
  mcpCallOf,
  ownerWithConnection,
} from "./mcp-approval-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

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
  fakeUntappedTools.add("undo_receipt_item");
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
