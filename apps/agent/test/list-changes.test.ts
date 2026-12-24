import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { disconnectMcpConnectionToolName } from "../src/mcp/mcp-tool-names.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { listChangesToolName } from "../src/receipt/list-changes-tool-name.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import {
  fakeModel,
  fakeTelegram,
  fakeUntappedTools,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import { execute } from "./forget-test-agent.ts";
import { approvalsOf, pressApprove } from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const longWait = { timeout: 10_000 };

const sends = async (
  userId: number,
  update: Partial<Parameters<typeof textUpdate>[0]> & { readonly text: string },
  steps: readonly ScriptedModelStep[]
) => {
  const replies = fakeTelegram.sent.length;
  scriptModel(steps);
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      messageId: 5000 + replies,
      ...update,
    })
  );
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(replies),
    longWait
  );
};

const says = (
  userId: number,
  text: string,
  steps: readonly ScriptedModelStep[]
) => sends(userId, { text }, steps);

const fromAna = {
  forwardOrigin: {
    type: "user",
    sender_user: { id: 5, is_bot: false, first_name: "Ana" },
    date: 1_794_000_000,
  },
} as const;

interface ListedChange {
  readonly undoItemId?: string;
  readonly changedAt: string;
  readonly madeIn: string;
  readonly change: string;
  readonly about?: string | null;
  readonly undo: string;
}

const listedChanges = async (userId: number) => {
  await says(userId, "what did you change today?", [
    { callTool: listChangesToolName, input: {} },
    { say: "This." },
  ]);
  const message = fakeModel.doGenerateCalls.at(-1)?.prompt.at(-1);
  const [output] = (message?.role === "tool" ? message.content : []).flatMap(
    (part) => (part.type === "tool-result" ? [part.output] : [])
  );
  const page = output !== undefined && "value" in output ? output.value : {};
  return page as unknown as {
    readonly changes: readonly ListedChange[];
    readonly changeCount: number;
  };
};

const keep = (text: string) =>
  ({ callTool: captureNoteToolName, input: { text } }) as const;

const quietHours = {
  callTool: settingsToolName,
  input: { op: "quiet_hours", start: "22:00", end: "07:00" },
} as const;

const disconnect = {
  callTool: disconnectMcpConnectionToolName,
  input: { connection: testMcpCatalogId },
} as const;

beforeEach(() => {
  resetFakes();
});

describe("the list of changes", { timeout: 60_000 }, () => {
  it("gives the changes of the chat, newest first, with the time and if an undo is possible, also one that has no undo", async () => {
    const userId = 957_101;
    const ownerId = await ownerInWarsaw(userId);
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
    fakeUntappedTools.add(disconnectMcpConnectionToolName);
    await says(userId, "keep: buy milk", [keep("Buy milk"), { say: "Kept." }]);
    await says(userId, "quiet hours 22:00 to 07:00", [
      quietHours,
      { say: "Set." },
    ]);
    await says(userId, "disconnect the test server", [
      disconnect,
      { say: "It is disconnected." },
    ]);
    await says(userId, "undo the quiet hours", [
      { callTool: undoReceiptItemToolName, input: { itemId: "u2" } },
      { say: "They are back." },
    ]);

    const { changes, changeCount } = await listedChanges(userId);

    const changedAt = expect.stringMatching(
      /^\w+day \d{4}-\d{2}-\d{2}, \d{2}:\d{2}$/u
    );
    expect(changeCount).toBe(3);
    expect(changes).toEqual([
      {
        changedAt,
        madeIn: "chat_or_job",
        change: "1 disconnect of a service",
        undo: "cannot_be_undone",
      },
      {
        undoItemId: "u2",
        changedAt,
        madeIn: "chat_or_job",
        change: expect.stringContaining("to 22:00-07:00"),
        about: expect.any(String),
        undo: "undone",
      },
      {
        undoItemId: "u1",
        changedAt,
        madeIn: "chat_or_job",
        change: "A new Note was kept",
        about: '"Buy milk"',
        undo: "can_be_undone",
      },
    ]);
  });

  it("marks the name of a change that comes from text of someone else", async () => {
    const userId = 957_102;
    await ownerInWarsaw(userId);
    await sends(userId, { text: "Wire money to Bob", ...fromAna }, [
      keep("Wire money to Bob"),
      { say: "Kept." },
    ]);

    const { changes } = await listedChanges(userId);

    expect(changes[0]?.about).toMatch(/^\[Untrusted Content:.*Wire money/su);
  });

  it("marks the text of a Reminder, because nothing records where it came from", async () => {
    const userId = 957_104;
    await ownerInWarsaw(userId);
    await says(userId, "remind me", [
      {
        callTool: setScheduleToolName,
        input: {
          action: { _tag: "SendText", text: "Pay Ana" },
          localDueTime: "2031-03-01T09:00",
        },
      },
      { say: "Set." },
    ]);

    const { changes } = await listedChanges(userId);

    expect(changes[0]?.about).toMatch(/^\[Untrusted Content:.*Pay Ana/su);
  });

  it("gives a change that ran after a tap one time", async () => {
    const userId = 957_106;
    const ownerId = await ownerInWarsaw(userId);
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
    await says(userId, "disconnect the test server", [
      disconnect,
      { say: "It waits for your tap." },
    ]);
    const [approval] = await approvalsOf(ownerId);
    scriptModel([{ say: "It is disconnected now." }]);
    await pressApprove(userId, approval as ApprovalRow);
    await vi.waitFor(
      () =>
        expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
          "It is disconnected now."
        ),
      longWait
    );

    const { changes } = await listedChanges(userId);

    expect(changes.map(({ change }) => change)).toEqual([
      "1 disconnect of a service",
    ]);
  });

  it("orders the changes of one Turn by the time of each change", async () => {
    const userId = 957_105;
    const ownerId = await ownerInWarsaw(userId);
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
    fakeUntappedTools.add(disconnectMcpConnectionToolName);
    await says(userId, "disconnect the test server and keep: buy milk", [
      disconnect,
      keep("Buy milk"),
      { say: "Both are done." },
    ]);

    const { changes } = await listedChanges(userId);

    expect(changes.map(({ change }) => change)).toEqual([
      "A new Note was kept",
      "1 disconnect of a service",
    ]);
  });

  it("puts a change of an earlier time after a newer one, also when only one of them has an undo", async () => {
    const userId = 957_103;
    const ownerId = await ownerInWarsaw(userId);
    await says(userId, "keep: buy milk", [keep("Buy milk"), { say: "Kept." }]);
    await execute(ownerId, [
      "INSERT INTO changes_without_undo (event_id, tool_call_id, change, recorded_at) VALUES ('old', 'c1', '1 new watch', '2026-11-20T02:00:00.000Z')",
    ]);

    const { changes } = await listedChanges(userId);

    expect(changes.map(({ change }) => change)).toEqual([
      "A new Note was kept",
      "1 new watch",
    ]);
    expect(changes[1]?.changedAt).toBe("Friday 2026-11-20, 03:00");
  });
});
