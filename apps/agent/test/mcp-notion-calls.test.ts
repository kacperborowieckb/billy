import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { findMcpToolsToolName } from "../src/mcp/mcp-tool-names.ts";
import { untrustedContentOpening } from "../src/notes/note.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeReviewerModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import {
  approvalsOf,
  askForCall,
  mcpCallOf,
  ownerWithConnection,
  pressApprove,
  say,
  toolOutputOf,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import { withReceipt } from "./receipt-lines.ts";

const notionCallOf = (tool: string, args: Record<string, unknown>) =>
  mcpCallOf(notionCatalogEntry.catalogId, tool, args);

const promptText = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);

const writeCallsOf = (tool: string) =>
  fakeMcpServer.calls.filter((call) => call.tool === tool);

beforeEach(() => {
  resetFakes();
  fakeMcpServer.useTools(fakeNotionTools);
});

describe(
  "The confirmation argument of a Notion call",
  { timeout: 40_000 },
  () => {
    it.each([
      {
        userId: 9600,
        tool: "notion-delete-pages",
        args: { page_ids: ["page-1"] },
        line: 'Notion: move to Trash: "page-1"',
      },
      {
        userId: 100_142,
        tool: "notion-delete-databases",
        args: { database_ids: ["database-1"], user_confirmed: false },
        line: 'Notion: move databases to Trash: "database-1"',
      },
      {
        userId: 100_143,
        tool: "notion-restore-version",
        args: { page: "page-1", time: "2026-11-01T10:00:00Z" },
        line: 'Notion: restore "page-1" to its version of "2026-11-01T10:00:00Z"',
      },
    ])(
      "is set by the Approve press of the Owner for $tool",
      async ({ userId, tool, args, line }) => {
        const { approval } = await askForCall(userId, notionCallOf(tool, args));
        expect(approval.summary).toBe(line);
        expect(writeCallsOf(tool)).toEqual([]);
        scriptModel([{ say: "It is done." }]);

        const sentBefore = fakeTelegram.sent.length;
        await pressApprove(userId, approval);
        await waitForSentAfter(sentBefore);

        expect(writeCallsOf(tool)).toEqual([
          { tool, arguments: { ...args, user_confirmed: true } },
        ]);
      }
    );

    it("is explained to the model in code text, with the change list that a restore needs first", async () => {
      await ownerWithConnection(100_144, notionCatalogEntry.catalogId);
      scriptModel([
        {
          callTool: findMcpToolsToolName,
          input: {
            connection: notionCatalogEntry.catalogId,
            query: "notion-restore-version",
          },
        },
        { say: "Found it." },
      ]);

      await say(100_144, "how do I restore a page?", 0);

      const prompt = promptText();
      const notes = prompt.slice(prompt.indexOf('"notes"'));
      expect(notes).toContain("Code sets user_confirmed to true");
      expect(notes).toContain("notion-get-version-changes");
      expect(notes).not.toContain(untrustedContentOpening);
    });
  }
);

describe("A Notion page update", { timeout: 40_000 }, () => {
  it.each([
    { userId: 100_145, command: "replace_content", needs: "new_str" },
    { userId: 100_146, command: "insert_content", needs: "content" },
    { userId: 100_147, command: "update_content", needs: "content_updates" },
    { userId: 100_148, command: "apply_template", needs: "template_id" },
    {
      userId: 100_149,
      command: "update_verification",
      needs: "verification_status",
    },
  ])(
    "with the command $command and no $needs is refused before an Approval",
    async ({ userId, command, needs }) => {
      const ownerId = await ownerWithConnection(
        userId,
        notionCatalogEntry.catalogId
      );
      scriptModel([
        notionCallOf("notion-update-page", { page_id: "page-1", command }),
        { say: "I could not change the page." },
      ]);

      await say(userId, "change the page", 0);

      await vi.waitFor(() =>
        expect(fakeTelegram.sent.at(-1)?.body.text).toBe(
          withReceipt(
            "I could not change the page.",
            "change in a connected service"
          )
        )
      );
      expect(toolOutputOf()).toContain(`needs the argument ${needs}`);
      expect(await approvalsOf(ownerId)).toEqual([]);
      expect(fakeMcpServer.calls).toEqual([]);
    }
  );

  const insertion = {
    page_id: "page-1",
    command: "insert_content",
    content: "Buy milk",
  };

  it("that may delete content shows the inserted text in the Approval line", async () => {
    const { approval } = await askForCall(
      100_150,
      notionCallOf("notion-update-page", {
        ...insertion,
        allow_deleting_content: true,
      })
    );

    expect(approval.summary).toBe(
      'Notion: update page "page-1": "insert_content", inserted text "Buy milk", may delete content: true'
    );
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain("Buy milk");
  });

  it("that only inserts text runs with no Approval and no review in an owner Turn", async () => {
    const ownerId = await ownerWithConnection(
      100_151,
      notionCatalogEntry.catalogId
    );
    scriptModel([
      notionCallOf("notion-update-page", insertion),
      { say: "I added it." },
    ]);

    await say(100_151, "add milk to my list", 0);

    await vi.waitFor(() =>
      expect(fakeMcpServer.calls).toEqual([
        { tool: "notion-update-page", arguments: insertion },
      ])
    );
    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
  });

  it("that only inserts text runs after Auto-review allows it in an untrusted Turn, and a replace waits for the Owner", async () => {
    const ownerId = await ownerWithConnection(
      9622,
      notionCatalogEntry.catalogId
    );
    const replacement = {
      page_id: "page-1",
      command: "replace_content",
      new_str: "Only milk",
    };
    scriptReviewer([{ answer: "allow" }]);
    scriptModel([
      notionCallOf("notion-fetch", { id: "page-1" }),
      notionCallOf("notion-update-page", insertion),
      notionCallOf("notion-update-page", replacement),
      { say: "The replacement waits." },
    ]);

    await say(9622, "add milk to my list, then keep only milk", 0);

    await vi.waitFor(async () =>
      expect(await approvalsOf(ownerId)).toEqual([
        expect.objectContaining({
          summary:
            'Notion: update page "page-1": "replace_content", text "Only milk"',
        }),
      ])
    );
    expect(fakeReviewerModel.doGenerateCalls).toHaveLength(1);
    expect(fakeMcpServer.calls.map((call) => call.arguments)).toEqual([
      { id: "page-1" },
      insertion,
      { id: "page-1" },
    ]);
  });
});
