import { env, runInDurableObject } from "cloudflare:test";
import { expect, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { fakeModel, fakeTelegram, scriptModel } from "./fakes.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

export const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

export interface ApprovalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  tool_name: string;
  summary: string;
  state: string;
  channel_message_id: string | null;
  expected_fingerprint: string | null;
}

export const approvalsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<ApprovalRow>("SELECT * FROM pending_approvals ORDER BY position")
      .toArray()
  );

export const statesOf = async (ownerId: string) => {
  const rows = await approvalsOf(ownerId);
  return rows.map((row) => row.state);
};

export interface ProposalRow extends ApprovalRow {
  readonly origin: string;
  readonly trust_level: string;
  readonly reviewer_reason: string | null;
  readonly created_at: string;
  readonly expires_at: string;
}

export const proposalsOf = async (ownerId: string) =>
  (await approvalsOf(ownerId)) as ProposalRow[];

export const pendingProposals = (ownerId: string, count: number) =>
  vi.waitFor(async () => {
    const rows = await proposalsOf(ownerId);
    expect(rows.map((row) => row.state)).toEqual(
      Array.from({ length: count }, () => "pending")
    );
    return rows;
  });

export const buttonsOf = (row: ApprovalRow) => [
  { text: "Approve", callback_data: `approve:${row.pending_approval_id}` },
  { text: "Reject", callback_data: `reject:${row.pending_approval_id}` },
  { text: "Details", callback_data: `details:${row.pending_approval_id}` },
];

export const ownerWithConnection = async (
  telegramUserId: number,
  catalogId: string = testMcpCatalogId
) => {
  const ownerId = await addOwner(telegramUserId);
  await env.MCP_HUB.getByName(ownerId).addConnection(
    catalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );
  return ownerId;
};

export const say = async (
  telegramUserId: number,
  text: string,
  sentSoFar: number
) => {
  await telegramWebhook(textUpdate({ fromUserId: telegramUserId, text }));
  await vi.waitFor(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThan(sentSoFar)
  );
};

export const toolOutputOf = (toolName: string = callMcpToolToolName) => {
  const prompt = fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];
  const part = prompt
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .findLast(
      (candidate) =>
        candidate.type === "tool-result" && candidate.toolName === toolName
    );
  return JSON.stringify(part?.type === "tool-result" ? part.output : undefined);
};

export const mcpCallOf = (
  connection: string,
  tool: string,
  args: Record<string, unknown> = {}
) => ({
  callTool: callMcpToolToolName,
  input: { connection, tool, arguments: args },
});

export const askForCall = async (
  userId: number,
  call: ReturnType<typeof mcpCallOf>
) => {
  const ownerId = await ownerWithConnection(userId, call.input.connection);
  scriptModel([call, { say: "This waits for your Approval." }]);
  await say(userId, `run ${call.input.tool}`, 0);
  const [approval] = await vi.waitFor(async () => {
    const rows = await approvalsOf(ownerId);
    expect(rows.filter((row) => row.state === "pending")).toHaveLength(1);
    return rows;
  });
  return { ownerId, approval: approval as ApprovalRow };
};

export const press = (userId: number, data: string, messageId: number) =>
  telegramWebhook(pressUpdate({ fromUserId: userId, data, messageId }));

export const pressApprove = (userId: number, approval: ApprovalRow) =>
  press(
    userId,
    `approve:${approval.pending_approval_id}`,
    Number(approval.channel_message_id)
  );

export const waitForSentAfter = (sentBefore: number, count = 1) =>
  vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(sentBefore + count), {
    timeout: 10_000,
  });
