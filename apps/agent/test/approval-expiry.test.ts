import {
  abortAllDurableObjects,
  env,
  runInDurableObject,
} from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { expiredStatus } from "../src/approval/approval-status.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { setDistantNightReview } from "./distant-night-review.ts";
import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeLastingTools,
  fakeModel,
  fakeTelegram,
  fakeTool,
  fakeToolApprovalExpiryMillis,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedToolCall } from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { onlyTheRetentionAlarm } from "./trace-retention-alarm.ts";
import {
  scheduledTaskRequest,
  seedUntrustedHistory,
} from "./untrusted-history.ts";

interface PendingApprovalRow extends Record<string, SqlStorageValue> {
  kind: string;
  pending_approval_id: string;
  turn_event_id: string;
  tool_name: string;
  state: string;
  created_at: string;
  expires_at: string;
  channel_message_id: string | null;
}

const longAgo = "2000-01-01T00:00:00.000Z";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string,
  ...bindings: string[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query, ...bindings).toArray()
  );

const pendingApprovalsOf = (ownerId: string) =>
  rowsOf<PendingApprovalRow>(
    ownerId,
    "SELECT * FROM pending_approvals ORDER BY position"
  );

const countOf = async (ownerId: string, table: string) => {
  const [row] = await rowsOf<{ count: number }>(
    ownerId,
    `SELECT count(*) AS count FROM ${table}`
  );
  return row?.count;
};

const journalOf = async (ownerId: string, kind: string) => {
  const rows = await rowsOf<{ record: string }>(
    ownerId,
    "SELECT record FROM journal_entries WHERE kind = ? ORDER BY sequence",
    kind
  );
  return rows.map((row) => JSON.parse(row.record));
};

const lastConversationEntry = async (ownerId: string) => {
  const rows = await rowsOf<{ message: string }>(
    ownerId,
    "SELECT message FROM conversation_messages ORDER BY sequence DESC LIMIT 1"
  );
  return rows.map((row) => JSON.parse(row.message)).at(0);
};

const alarmsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), async (instance) => {
    const sdkSchedules = await instance.listSchedules();
    return sdkSchedules
      .filter((schedule) => schedule.callback === "fireDueSchedules")
      .map((schedule) => schedule.time);
  });

const epochSecondsOf = (instant: string) =>
  Math.ceil(Date.parse(instant) / 1000);

const makeDue = (ownerId: string, pendingApprovalId: string) =>
  rowsOf(
    ownerId,
    "UPDATE pending_approvals SET expires_at = ? WHERE pending_approval_id = ?",
    longAgo,
    pendingApprovalId
  );

const fireTheAlarm = async (ownerId: string) => {
  const agent = await agentOf(ownerId);
  await advanceWhile(
    runInDurableObject(agent, (instance) => instance.fireDueSchedules())
  );
};

const waitFor = (check: () => unknown) =>
  vi.waitFor(check, { timeout: 10_000 });

const waitForPending = (ownerId: string, count: number) =>
  waitFor(async () => {
    const rows = await pendingApprovalsOf(ownerId);
    expect(rows.filter((row) => row.state === "pending")).toHaveLength(count);
  });

const askInOwnWords = async (userId: number, ownerId: string) => {
  await seedUntrustedHistory(ownerId);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: scheduledTaskRequest })
  );
};

const scheduledTaskInput = {
  action: { _tag: "RunPrompt", prompt: "Call Ana about dinner" },
  localDueTime: "2099-11-26T09:00",
  ownerAskedForSchedule: true,
};

const scheduledTaskSummary =
  'Set Scheduled Task "Call Ana about dinner", Thu 26 Nov 2099, 09:00';

const wordSummary = 'Keep the word "dinner"';

const lifetimeOf = (row: PendingApprovalRow | undefined) =>
  Math.round(
    (Date.parse(row?.expires_at ?? "") - Date.parse(row?.created_at ?? "")) /
      1000
  ) * 1000;

const askForApprovals = async (
  userId: number,
  calls: readonly ScriptedToolCall[],
  rows = calls.length
) => {
  const ownerId = await ownerInWarsaw(userId);
  await setDistantNightReview(ownerId);
  scriptModel([{ callTools: calls }, { say: "This waits for your Approval." }]);
  await askInOwnWords(userId, ownerId);
  await waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));
  await waitForPending(ownerId, rows);
  return { ownerId, approvals: await pendingApprovalsOf(ownerId) };
};

const askForScheduledTask = async (userId: number) => {
  const { ownerId, approvals } = await askForApprovals(userId, [
    { tool: setScheduleToolName, input: scheduledTaskInput },
  ]);
  const [approval] = approvals;
  return {
    ownerId,
    id: approval?.pending_approval_id ?? "",
    turnEventId: approval?.turn_event_id ?? "",
    expiresAt: approval?.expires_at ?? "",
    messageId: Number(approval?.channel_message_id),
  };
};

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeLastingTools.add("set_schedule").add("change_schedule");
});

describe("Pending Approvals expire", { timeout: 40_000 }, () => {
  it("arms the alarm at the reminder instant and expires the Pending Approval there with no model call, also after a reset", async () => {
    const { ownerId, id, turnEventId, expiresAt, messageId } =
      await askForScheduledTask(7301);
    const [asked] = await pendingApprovalsOf(ownerId);
    expect(await alarmsOf(ownerId)).toEqual([
      epochSecondsOf(String(asked?.remind_at)),
    ]);
    expect(asked?.expires_at).toBe(expiresAt);
    const modelCalls = fakeModel.doGenerateCalls.length;
    const traces = await countOf(ownerId, "turn_traces");

    await abortAllDurableObjects();
    await makeDue(ownerId, id);
    await fireTheAlarm(ownerId);

    const [approval] = await pendingApprovalsOf(ownerId);
    expect(approval?.state).toBe("expired");
    expect(await journalOf(ownerId, "ApprovalExpired")).toEqual([
      { _tag: "ApprovalExpired", eventId: turnEventId, pendingApprovalId: id },
    ]);
    expect(fakeTelegram.edits.map((edit) => edit.body)).toEqual([
      {
        chat_id: 7301,
        message_id: messageId,
        link_preview_options: { is_disabled: true },
        text: `This waits for your Approval:\n${scheduledTaskSummary}\n${expiredStatus}`,
        reply_markup: { inline_keyboard: [] },
      },
    ]);
    expect(await lastConversationEntry(ownerId)).toEqual({
      role: "assistant",
      content: `Approval ${id} (${setScheduleToolName}): expired`,
    });
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
    expect(await countOf(ownerId, "turn_traces")).toBe(traces);
    expect(
      await countOf(
        ownerId,
        "schedules WHERE set_by = 'owner' AND action != 'night_review'"
      )
    ).toBe(0);
    expect(await alarmsOf(ownerId)).toEqual(
      await onlyTheRetentionAlarm(ownerId)
    );

    await fireTheAlarm(ownerId);
    expect(fakeTelegram.edits).toHaveLength(1);
    expect(await journalOf(ownerId, "ApprovalExpired")).toHaveLength(1);
  });

  it("retries a refused edit of the expired Approval message until it succeeds", async () => {
    const { ownerId, id, messageId } = await askForScheduledTask(7311);
    fakeTelegram.refuseNextEdits(1);
    await makeDue(ownerId, id);

    await advanceWhile(fireTheAlarm(ownerId));

    expect(fakeTelegram.edits).toHaveLength(2);
    expect(fakeTelegram.edits[1]?.body).toEqual({
      chat_id: 7311,
      message_id: messageId,
      link_preview_options: { is_disabled: true },
      text: `This waits for your Approval:\n${scheduledTaskSummary}\n${expiredStatus}`,
      reply_markup: { inline_keyboard: [] },
    });
    const [approval] = await pendingApprovalsOf(ownerId);
    expect(approval?.state).toBe("expired");
  });

  it("gives a Batch the shortest expiry of the tools of its calls and expires the whole Batch there", async () => {
    const { ownerId, approvals } = await askForApprovals(
      7303,
      [
        { tool: setScheduleToolName, input: scheduledTaskInput },
        { tool: fakeTool.name, input: { word: "dinner" } },
      ],
      1
    );
    const [batch] = approvals;
    expect(approvals).toHaveLength(1);
    expect(batch?.kind).toBe("batch");
    expect(lifetimeOf(batch)).toBe(fakeToolApprovalExpiryMillis);
    expect(await alarmsOf(ownerId)).toEqual([
      epochSecondsOf(String(batch?.remind_at)),
    ]);

    await makeDue(ownerId, batch?.pending_approval_id ?? "");
    await fireTheAlarm(ownerId);

    const rows = await pendingApprovalsOf(ownerId);
    expect(rows.map((row) => row.state)).toEqual(["expired"]);
    expect(fakeTelegram.edits[0]?.body).toEqual({
      chat_id: 7303,
      message_id: Number(batch?.channel_message_id),
      link_preview_options: { is_disabled: true },
      text: `1. ${scheduledTaskSummary}\n2. ${wordSummary}\n${expiredStatus}`,
      reply_markup: { inline_keyboard: [] },
    });
    expect(fakeTool.kept).toEqual([]);
  });
});
