import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { notDoneLines } from "./receipt-lines.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const ownerWithConnection = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  await env.MCP_HUB.getByName(ownerId).addConnection(
    testMcpCatalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );
};

const rename = (arguments_: Record<string, unknown>) => ({
  tool: callMcpToolToolName,
  input: {
    connection: testMcpCatalogId,
    tool: "rename_page",
    arguments: arguments_,
  },
});

const wrongArguments = { id: "1", title: "Plans", color: "red" };

const rightArguments = { id: "1", title: "Plans" };

const search = {
  tool: callMcpToolToolName,
  input: {
    connection: testMcpCatalogId,
    tool: "search",
    arguments: { query: "pages" },
  },
};

const askAndWaitForReply = async (userId: number, reply: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text: "rename it" }));
  await vi.waitFor(
    () => expect(fakeTelegram.sent.at(-1)?.body.text).toContain(reply),
    { timeout: 10_000 }
  );
  return fakeTelegram.sent.at(-1)?.body.text;
};

beforeEach(() => {
  resetFakes();
});

describe(
  "a failed try of a service call that a later call of the same tool fixes",
  { timeout: 60_000 },
  () => {
    it("has no Not done line when a call with an argument that the tool lacks is followed by a good call", async () => {
      await ownerWithConnection(100_407);
      scriptModel([
        { callTools: [rename(wrongArguments)] },
        { callTools: [rename(rightArguments)] },
        { say: "Renamed." },
      ]);

      const text = await askAndWaitForReply(100_407, "Renamed.");

      expect(text).toBe("Renamed.");
      expect(fakeMcpServer.calls).toEqual([
        { tool: "rename_page", arguments: rightArguments },
      ]);
    });

    it("keeps the line when only the failed call was made", async () => {
      await ownerWithConnection(100_408);
      scriptModel([
        { callTools: [rename(wrongArguments)] },
        { say: "Could not rename it." },
      ]);

      const text = await askAndWaitForReply(100_408, "Could not rename it.");

      expect(text).toBe(
        [
          "Could not rename it.",
          "",
          ...notDoneLines("change in a connected service"),
        ].join("\n")
      );
      expect(fakeMcpServer.calls).toEqual([]);
    });

    it("keeps the line when a call of another tool ran after the failed call", async () => {
      await ownerWithConnection(100_409);
      scriptModel([
        { callTools: [rename(wrongArguments)] },
        { callTools: [search] },
        { say: "Searched." },
      ]);

      const text = await askAndWaitForReply(100_409, "Searched.");

      expect(text).toBe(
        [
          "Searched.",
          "",
          ...notDoneLines("change in a connected service"),
        ].join("\n")
      );
    });
  }
);
