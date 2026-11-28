import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import { findMcpToolsToolName } from "../src/mcp/mcp-tool-names.ts";
import { notionCatalogEntry } from "../src/mcp/notion/notion-catalog-entry.ts";
import { untrustedContentOpening } from "../src/notes/note.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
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

const notionCallOf = (tool: string, args: Record<string, unknown>) =>
  mcpCallOf(notionCatalogEntry.catalogId, tool, args);

const promptText = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);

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
        userId: 9601,
        tool: "notion-delete-databases",
        args: { database_ids: ["database-1"], user_confirmed: false },
        line: 'Notion: move databases to Trash: "database-1"',
      },
      {
        userId: 9602,
        tool: "notion-restore-version",
        args: { page: "page-1", time: "2026-11-01T10:00:00Z" },
        line: 'Notion: restore "page-1" to its version of "2026-11-01T10:00:00Z"',
      },
    ])(
      "is set by the Approve press of the Owner for $tool",
      async ({ userId, tool, args, line }) => {
        const { approval } = await askForCall(userId, notionCallOf(tool, args));
        expect(approval.summary).toBe(line);
        expect(fakeMcpServer.calls).toEqual([]);
        scriptModel([{ say: "It is done." }]);

        const sentBefore = fakeTelegram.sent.length;
        await pressApprove(userId, approval);
        await waitForSentAfter(sentBefore);

        expect(fakeMcpServer.calls).toEqual([
          { tool, arguments: { ...args, user_confirmed: true } },
        ]);
      }
    );

    it("is explained to the model in code text, with the change list that a restore needs first", async () => {
      await ownerWithConnection(9603, notionCatalogEntry.catalogId);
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

      await say(9603, "how do I restore a page?", 0);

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
    { userId: 9610, command: "replace_content", needs: "new_str" },
    { userId: 9611, command: "insert_content", needs: "content" },
    { userId: 9612, command: "update_content", needs: "content_updates" },
    { userId: 9613, command: "apply_template", needs: "template_id" },
    {
      userId: 9614,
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
          "I could not change the page."
        )
      );
      expect(toolOutputOf()).toContain(`needs the argument ${needs}`);
      expect(await approvalsOf(ownerId)).toEqual([]);
      expect(fakeMcpServer.calls).toEqual([]);
    }
  );

  it("that inserts text shows the text in the Approval line", async () => {
    const { approval } = await askForCall(
      9620,
      notionCallOf("notion-update-page", {
        page_id: "page-1",
        command: "insert_content",
        content: "Buy milk",
      })
    );

    expect(approval.summary).toBe(
      'Notion: update page "page-1": "insert_content", inserted text "Buy milk"'
    );
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain("Buy milk");
  });
});
