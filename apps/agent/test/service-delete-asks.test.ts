import { beforeEach, describe, expect, it, vi } from "vitest";

import { connectionsToolName } from "../src/mcp/connections-tool-names.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import {
  fakeMcpServer,
  fakeReviewerModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import { approvalsOf, ownerWithConnection } from "./mcp-approval-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const trashPage = {
  callTool: callMcpToolToolName,
  input: {
    connection: testMcpCatalogId,
    tool: "trash_page",
    arguments: { id: "1" },
  },
};

const search = {
  callTool: callMcpToolToolName,
  input: { connection: testMcpCatalogId, tool: "search", arguments: {} },
};

const disconnect = {
  callTool: connectionsToolName,
  input: { op: "disconnect", connection: testMcpCatalogId },
};

const waitingReply = "waits for your Approval:";

const askFor = async (
  userId: number,
  calls: readonly (typeof trashPage | typeof search | typeof disconnect)[]
) => {
  scriptReviewer([{ answer: "allow" }]);
  scriptModel([...calls, { say: "It waits." }]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "delete it, I approve" })
  );
  await vi.waitFor(
    () => expect(fakeTelegram.sent.at(-1)?.body.text).toContain(waitingReply),
    { timeout: 10_000 }
  );
};

const waitingToolsOf = async (ownerId: string) => {
  const approvals = await approvalsOf(ownerId);
  return approvals.map(({ tool_name, state }) => ({ tool_name, state }));
};

const toolsSentToTheService = () => fakeMcpServer.calls.map(({ tool }) => tool);

beforeEach(() => {
  resetFakes();
});

describe(
  "a delete with a reviewer that always answers allow",
  { timeout: 60_000 },
  () => {
    it("asks for a service delete in an owner Turn, with no review", async () => {
      const ownerId = await ownerWithConnection(100_841);

      await askFor(100_841, [trashPage]);

      expect(await waitingToolsOf(ownerId)).toEqual([
        { tool_name: callMcpToolToolName, state: "pending" },
      ]);
      expect(toolsSentToTheService()).toEqual([]);
      expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    });

    it("asks for a service delete in an untrusted Turn, with no review", async () => {
      const ownerId = await ownerWithConnection(100_842);

      await askFor(100_842, [search, trashPage]);

      expect(await waitingToolsOf(ownerId)).toEqual([
        { tool_name: callMcpToolToolName, state: "pending" },
      ]);
      expect(toolsSentToTheService()).toEqual(["search"]);
      expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    });

    it("asks for a disconnect in an untrusted Turn, with no review", async () => {
      const ownerId = await ownerWithConnection(100_843);

      await askFor(100_843, [search, disconnect]);

      expect(await waitingToolsOf(ownerId)).toEqual([
        { tool_name: connectionsToolName, state: "pending" },
      ]);
      expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    });
  }
);
