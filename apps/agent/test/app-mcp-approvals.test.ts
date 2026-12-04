import type { PageFrame, TranscriptItem } from "@repo/contracts/transcript";
import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import type { FakeMcpCallParams } from "../control/fake-mcp-server.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { deviceClient, newClientMessageId } from "./device-client.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { useFakeClock } from "./fake-clock.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  mcpCallOf,
  ownerWithConnection,
} from "./mcp-approval-flow.ts";

interface ApprovalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  kind: string;
  state: string;
  channel: string | null;
  channel_message_id: string | null;
}

const approvalsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<ApprovalRow>(
        "SELECT pending_approval_id, kind, state, channel, channel_message_id FROM pending_approvals ORDER BY position"
      )
      .toArray()
  );

const waitFor = <Value>(check: () => Promise<Value>) =>
  vi.waitFor(check, { timeout: 10_000 });

const waitForInboxDone = (ownerId: string) =>
  waitFor(async () => {
    const pending = await runInDurableObject(
      await agentOf(ownerId),
      (_, state) =>
        state.storage.sql
          .exec("SELECT event_id FROM inbox_events WHERE state = 'pending'")
          .toArray()
    );
    expect(pending).toEqual([]);
  });

const pendingApprovalOf = (ownerId: string, kind: string) =>
  waitFor(async () => {
    const rows = await approvalsOf(ownerId);
    const found = rows.find(
      (row) => row.kind === kind && row.state === "pending"
    );
    expect(found).toBeDefined();
    return found as ApprovalRow;
  });

const approvalsItemOf = (page: PageFrame, itemId: string) =>
  page.items.find(
    (item): item is Extract<TranscriptItem, { _tag: "BillyApprovals" }> =>
      item._tag === "BillyApprovals" && item.itemId === itemId
  );

const serviceCall = (tool: string, args: Record<string, string> = {}) => ({
  tool: callMcpToolToolName,
  input: { connection: testMcpCatalogId, tool, arguments: args },
});

const askingForm = {
  resultType: "input_required",
  inputRequests: {
    confirm: {
      method: "elicitation/create",
      params: {
        mode: "form",
        message: "Delete the event Lunch?",
        requestedSchema: {
          type: "object",
          properties: {
            approval_choice: {
              type: "string",
              enum: ["ALLOW_ONCE", "DENY_ONCE"],
              enumNames: ["Allow once", "Deny"],
            },
          },
        },
      },
    },
  },
  requestState: "state-1",
};

const askOnce = (_tool: string, _args: unknown, params: FakeMcpCallParams) =>
  params.inputResponses === undefined
    ? askingForm
    : textResult("The event is gone");

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeApp.useMobileChannel();
  fakeMcpServer.speakModernEra(true);
});

describe("service Approvals in the app", { timeout: 40_000 }, () => {
  it("shows a Batch with Approve all, runs each call once after one press, and shows the outcome", async () => {
    const ownerId = await ownerWithConnection(587_011);
    const app = await deviceClient(ownerId);
    scriptModel([
      {
        callTools: [
          serviceCall("create_page", { title: "Page 1" }),
          serviceCall("create_page", { title: "Page 2" }),
        ],
      },
      { say: "These wait for your Approval." },
    ]);
    await app.sendText(newClientMessageId(), "make two pages");
    const batch = await pendingApprovalOf(ownerId, "batch");
    await waitForInboxDone(ownerId);
    const itemId = batch.channel_message_id ?? "";
    const shown = approvalsItemOf(
      await app.read({ _tag: "ReadNewest" }),
      itemId
    );
    expect(batch.channel).toBe("app");
    expect(shown?.approvals).toEqual([
      expect.objectContaining({
        pendingApprovalId: batch.pending_approval_id,
        isBatch: true,
      }),
    ]);
    scriptModel([{ say: "Both pages are in." }]);
    const pressId = newClientMessageId();

    await app.press({
      pressId,
      itemId,
      pendingApprovalId: batch.pending_approval_id,
      answer: "approve",
    });
    await app.press({
      pressId,
      itemId,
      pendingApprovalId: batch.pending_approval_id,
      answer: "approve",
    });
    await waitForInboxDone(ownerId);

    expect(fakeMcpServer.calls.map(({ tool }) => tool)).toEqual([
      "create_page",
      "create_page",
    ]);
    const edited = approvalsItemOf(
      await app.read({ _tag: "ReadNewest" }),
      itemId
    );
    expect(edited?.approvals[0]?.status).toBeDefined();
    expect(fakeTelegram.sent).toEqual([]);
    app.socket.close();
  });

  it("shows a Server Question with its Choices and Decline, and a Choice press answers the service once", async () => {
    const ownerId = await ownerWithConnection(587_012);
    const app = await deviceClient(ownerId);
    fakeMcpServer.answerWith(askOnce);
    scriptModel([
      mcpCallOf(testMcpCatalogId, "search", { query: "lunch" }),
      { say: "Test server asks you to confirm." },
    ]);
    await app.sendText(newClientMessageId(), "delete the lunch");
    const question = await pendingApprovalOf(ownerId, "server_question");
    await waitForInboxDone(ownerId);
    const itemId = question.channel_message_id ?? "";
    const shown = approvalsItemOf(
      await app.read({ _tag: "ReadNewest" }),
      itemId
    );
    expect(question.channel).toBe("app");
    expect(shown?.approvals[0]?.serverQuestion?.choiceLabels).toHaveLength(2);
    const callsBefore = fakeMcpServer.calls.length;
    scriptModel([{ say: "Done." }]);

    await app.press({
      pressId: newClientMessageId(),
      itemId,
      pendingApprovalId: question.pending_approval_id,
      answer: "choose",
      choice: 0,
    });
    await waitForInboxDone(ownerId);

    expect(fakeMcpServer.calls).toHaveLength(callsBefore + 1);
    const edited = approvalsItemOf(
      await app.read({ _tag: "ReadNewest" }),
      itemId
    );
    expect(edited?.approvals[0]?.status).toBeDefined();
    expect(fakeTelegram.sent).toEqual([]);
    app.socket.close();
  });
});
