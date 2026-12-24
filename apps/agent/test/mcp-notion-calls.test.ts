import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import {
  fakeMcpServer,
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
import { withTold } from "./receipt-lines.ts";

const notionCallOf = (tool: string, args: Record<string, unknown>) =>
  mcpCallOf(notionCatalogEntry.catalogId, tool, args);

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
  }
);

describe("A Notion page update", { timeout: 40_000 }, () => {
  it.each([{ userId: 100_145, command: "replace_content", needs: "new_str" }])(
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
          withTold(
            "I could not change the page.",
            "I could not make a change in one of your connected services."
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

  it("that only inserts text waits for the Owner, also in an owner Turn and when the reviewer allows it", async () => {
    const ownerId = await ownerWithConnection(
      100_151,
      notionCatalogEntry.catalogId
    );
    scriptReviewer([{ answer: "allow" }]);
    scriptModel([
      notionCallOf("notion-update-page", insertion),
      { say: "It waits." },
    ]);

    await say(100_151, "add milk to my list", 0);

    await vi.waitFor(async () =>
      expect(await approvalsOf(ownerId)).toHaveLength(1)
    );
    expect(
      fakeMcpServer.calls.filter(({ tool }) => tool === "notion-update-page")
    ).toEqual([]);
  });
});
