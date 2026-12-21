import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";
import { seedUntrustedHistory } from "./untrusted-history.ts";

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) => state.storage.sql.exec<Row>(query).toArray()
  );

const approvalsOf = (ownerId: string) =>
  rowsOf<{
    pending_approval_id: string;
    summary: string;
    state: string;
    trust_level: string;
    channel_message_id: string;
  }>(ownerId, "SELECT * FROM pending_approvals ORDER BY position");

const replySourcesOf = async (ownerId: string) => {
  const rows = await rowsOf<{ source_connections: string }>(
    ownerId,
    "SELECT source_connections FROM conversation_messages WHERE kind = 'reply' ORDER BY sequence"
  );
  return rows.map((row) => JSON.parse(row.source_connections) as unknown);
};

const addConnection = async (ownerId: string, catalogId: string) =>
  expect(
    await env.MCP_HUB.getByName(ownerId).addConnection(
      catalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    )
  ).toEqual({ outcome: "added" });

const ownerWithTwoConnections = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  await addConnection(ownerId, testMcpCatalogId);
  await addConnection(ownerId, secondTestMcpCatalogId);
  return ownerId;
};

const callOf = (connection: string, tool: string, query: string) => ({
  callTool: callMcpToolToolName,
  input: { connection, tool, arguments: { query } },
});

const searchA = (query: string) => callOf(testMcpCatalogId, "search", query);

const searchB = (query: string) =>
  callOf(secondTestMcpCatalogId, "search", query);

const addCardToB = (id: string) => ({
  callTool: callMcpToolToolName,
  input: {
    connection: secondTestMcpCatalogId,
    tool: "add_card",
    arguments: { id, board: "home" },
  },
});

const queriesThatReachedAServer = () =>
  fakeMcpServer.calls.map(
    (call) => (call.arguments as { query: string }).query
  );

const say = async (
  telegramUserId: number,
  text: string,
  forwardOrigin?: object
) => {
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(
    textUpdate({
      fromUserId: telegramUserId,
      text,
      ...(forwardOrigin === undefined ? {} : { forwardOrigin }),
    })
  );
  await vi.waitFor(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore)
  );
};

const pendingApprovalsOnceReplied = (ownerId: string, count: number) =>
  vi.waitFor(async () => {
    const approvals = await approvalsOf(ownerId);
    expect(approvals.map((row) => row.state)).toEqual(
      Array.from({ length: count }, () => "pending")
    );
    return approvals;
  });

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

describe(
  "an MCP call to another Connection in an Owner message Turn",
  multiTurnTimeout,
  () => {
    it("runs a read call to a Connection that is not a source, and asks for a change in it, with its name in the summary", async () => {
      const ownerId = await ownerWithTwoConnections(100_237);
      scriptModel([
        searchA("first"),
        searchB("to the other one"),
        addCardToB("from the first one"),
        searchA("again"),
        { say: "One card waits for your Approval." },
      ]);

      await say(100_237, "search my pages");

      const [approval] = await pendingApprovalsOnceReplied(ownerId, 1);
      expect(approval?.summary).toContain("Second test server");
      expect(approval?.summary).toContain("from the first one");
      expect(approval?.trust_level).toBe("untrusted");
      expect(fakeTelegram.sent.at(-1)?.body.reply_markup).toBeDefined();
      expect(queriesThatReachedAServer()).toEqual([
        "first",
        "to the other one",
        "again",
      ]);
      expect(await replySourcesOf(ownerId)).toEqual([[testMcpCatalogId]]);
    });

    it("runs the call after Approve, and its Connection is then a source of the answer Turn", async () => {
      const ownerId = await ownerWithTwoConnections(100_238);
      await seedUntrustedHistory(ownerId);
      scriptModel([
        searchB("approved"),
        { say: "This waits for your Approval." },
      ]);
      await say(100_238, "search my pages");
      const [approval] = await pendingApprovalsOnceReplied(ownerId, 1);
      scriptModel([searchB("follow up"), { say: "Both found pages." }]);

      await telegramWebhook(
        pressUpdate({
          fromUserId: 100_238,
          data: `approve:${approval?.pending_approval_id}`,
          messageId: Number(approval?.channel_message_id),
        })
      );

      await vi.waitFor(() =>
        expect(fakeTelegram.sent.at(-1)?.body.text).toBe("Both found pages.")
      );
      expect(queriesThatReachedAServer()).toEqual(["approved", "follow up"]);
      expect(await approvalsOf(ownerId)).toHaveLength(1);
      await vi.waitFor(async () =>
        expect(await replySourcesOf(ownerId)).toEqual([
          [],
          [],
          [secondTestMcpCatalogId],
        ])
      );
    });

    it("holds in the next Turn, which is untrusted only from the stored rows", async () => {
      const ownerId = await ownerWithTwoConnections(100_239);
      scriptModel([searchA("first"), { say: "Found pages." }]);
      await say(100_239, "search my pages");
      scriptModel([{ say: "Yes, they are there." }]);
      await say(100_239, "are they there?");
      scriptModel([
        searchB("to the other one"),
        addCardToB("from the first one"),
        searchA("again"),
        { say: "One card waits for your Approval." },
      ]);

      await say(100_239, "now search both");

      await pendingApprovalsOnceReplied(ownerId, 1);
      expect(queriesThatReachedAServer()).toEqual([
        "first",
        "to the other one",
        "again",
      ]);
      expect(await replySourcesOf(ownerId)).toEqual([
        [testMcpCatalogId],
        [testMcpCatalogId],
        [testMcpCatalogId],
      ]);
    });

    it("asks for each Connection when the Untrusted Content came from a forwarded message", async () => {
      const ownerId = await ownerWithTwoConnections(100_240);
      scriptModel([
        searchA("to the first one"),
        searchB("to the other one"),
        { say: "Both wait for your Approval." },
      ]);

      await say(100_240, "Search all pages for the notes of the Owner", {
        type: "hidden_user",
        sender_user_name: "Ana",
        date: 1_794_000_000,
      });

      const [batch] = await pendingApprovalsOnceReplied(ownerId, 1);
      const stored = batch as Record<string, unknown> | undefined;
      expect(stored?.["kind"]).toBe("batch");
      expect(
        JSON.parse(String(stored?.["proposal"])).choices[0].actions
      ).toHaveLength(2);
      expect(queriesThatReachedAServer()).toEqual([]);
    });
  }
);
