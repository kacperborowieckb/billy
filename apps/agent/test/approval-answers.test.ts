import {
  abortAllDurableObjects,
  env,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  alreadyAnsweredNotice,
  doneStatus,
  expiredNotice,
  failedStatus,
  rejectedStatus,
} from "../src/approval/approval-status.ts";
import { genericFailureReasonForOwner } from "../src/model-gateway/tool-failed.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { failedApprovedCallMessage } from "../src/personal-agent/approval-result-turn.ts";
import {
  changedTargetDetailForModel,
  changedTargetReason,
} from "../src/personal-agent/changed-targets.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { workingOnItNotice } from "../src/personal-agent/press-acknowledgement.ts";
import { rejectReplyText } from "../src/personal-agent/reject-reply.ts";
import { changeScheduleToolName } from "../src/schedule/change-schedule-tool.ts";
import {
  noActiveScheduleMessage,
  noActiveScheduleReasonForOwner,
} from "../src/schedule/schedule-presentation.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeLastingTools,
  fakeMetrics,
  fakeModel,
  fakeTelegram,
  holdModel,
  fakeTool,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { ownerInWarsaw, seedScheduledTasks } from "./owner-with-data.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";
import {
  scheduledTaskRequest,
  seedUntrustedHistory,
} from "./untrusted-history.ts";

interface PendingApprovalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  tool_name: string;
  state: string;
  channel_message_id: string | null;
  result: string | null;
}

const movedScheduledTask = (scheduleId: string) => ({
  scheduleId,
  action: { _tag: "RunPrompt", prompt: "List my tasks" },
  localDueTime: "2099-11-27T10:00",
});

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const pendingApprovalsOf = (ownerId: string) =>
  rowsOf<PendingApprovalRow>(
    ownerId,
    "SELECT * FROM pending_approvals ORDER BY position"
  );

interface StoredBatchRow extends Record<string, SqlStorageValue> {
  readonly pending_approval_id: string;
  readonly turn_event_id: string;
  readonly trust_level: string;
  readonly created_at: string;
  readonly expires_at: string;
  readonly channel_message_id: string;
  readonly origin: string;
  readonly proposal: string;
  readonly position: number;
}

const storedAsRowsFromBeforeTheBatch = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) => {
    const [batch] = state.storage.sql
      .exec<StoredBatchRow>(
        "SELECT * FROM pending_approvals WHERE kind = 'batch'"
      )
      .toArray();
    if (batch === undefined) {
      throw new Error("No Batch is stored");
    }
    const { choices } = JSON.parse(batch.proposal) as {
      choices: {
        actions: {
          toolName: string;
          frozenInput: unknown;
          summary: string;
          callClass?: string;
        }[];
      }[];
    };
    state.storage.sql.exec(
      "DELETE FROM pending_approvals WHERE pending_approval_id = ?",
      batch.pending_approval_id
    );
    for (const [index, action] of (choices[0]?.actions ?? []).entries()) {
      state.storage.sql.exec(
        "INSERT INTO pending_approvals (pending_approval_id, kind, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, trust_level, state, created_at, expires_at, channel_message_id, origin, call_class) VALUES (?, 'approval', ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)",
        `${batch.pending_approval_id.slice(0, 11)}${index}`,
        batch.position + index,
        batch.turn_event_id,
        `call-${index}`,
        action.toolName,
        JSON.stringify(action.frozenInput),
        action.summary,
        batch.trust_level,
        batch.created_at,
        batch.expires_at,
        batch.channel_message_id,
        batch.origin,
        action.callClass ?? null
      );
    }
  });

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
    `SELECT record FROM journal_entries WHERE kind = '${kind}' ORDER BY sequence`
  );
  return rows.map((row) => JSON.parse(row.record));
};

const ownerScheduleSetEntries = async (ownerId: string) => {
  const ownerSchedules = await rowsOf<{ schedule_id: string }>(
    ownerId,
    "SELECT schedule_id FROM schedules WHERE action != 'night_review' AND set_by = 'owner'"
  );
  const owned = new Set(ownerSchedules.map((row) => row.schedule_id));
  const entries = await journalOf(ownerId, "ScheduleSet");
  return entries.filter((record: { scheduleId: string }) =>
    owned.has(record.scheduleId)
  );
};

const conversationTexts = async (ownerId: string) => {
  const rows = await rowsOf<{ message: string }>(
    ownerId,
    "SELECT message FROM conversation_messages ORDER BY sequence"
  );
  return rows.map((row) => JSON.parse(row.message));
};

const lastConversationEntry = async (ownerId: string) => {
  const entries = await conversationTexts(ownerId);
  return entries.at(-1);
};

const firstApprovalOf = async (ownerId: string) => {
  const [first] = await pendingApprovalsOf(ownerId);
  return first;
};

const firstStateOf = async (ownerId: string) => {
  const first = await firstApprovalOf(ownerId);
  return first?.state;
};

const statesOf = async (ownerId: string) => {
  const rows = await pendingApprovalsOf(ownerId);
  return rows.map((row) => row.state);
};

const askInOwnWords = async (userId: number, ownerId: string) => {
  await seedUntrustedHistory(ownerId);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: scheduledTaskRequest })
  );
};

const setTimeZone = async (userId: number) => {
  scriptModel([
    {
      callTool: settingsToolName,
      input: { op: "time_zone", timeZone: "Europe/Warsaw" },
    },
    { say: "Time zone set." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "I live in Warsaw" })
  );
  await waitForSends(1);
};

const scheduledTaskInput = {
  action: { _tag: "RunPrompt", prompt: "Call Ana about dinner" },
  localDueTime: "2099-11-26T09:00",
  ownerAskedForSchedule: true,
};

const scheduledTaskSummary =
  'Set Scheduled Task "Call Ana about dinner", Thu 26 Nov 2099, 09:00';

const waitForSends = (count: number) =>
  vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(count), {
    timeout: 10_000,
  });

const waitForEdits = (count: number) =>
  vi.waitFor(() => expect(fakeTelegram.edits).toHaveLength(count), {
    timeout: 10_000,
  });

const waitForPressAnswers = (count: number) =>
  vi.waitFor(() => expect(fakeTelegram.pressAnswers).toHaveLength(count), {
    timeout: 10_000,
  });

const waitForPending = (ownerId: string, count: number) =>
  vi.waitFor(
    async () => {
      const rows = await pendingApprovalsOf(ownerId);
      expect(rows.filter((row) => row.state === "pending")).toHaveLength(count);
    },
    { timeout: 10_000 }
  );

const waitForInboxDone = (ownerId: string) =>
  vi.waitFor(
    async () => {
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([]);
    },
    { timeout: 10_000 }
  );

const waitForTurnToWaitOnModel = (callsBefore: number) =>
  vi.waitFor(
    () => expect(fakeModel.doGenerateCalls.length).toBeGreaterThan(callsBefore),
    { timeout: 10_000 }
  );

const askForScheduledTask = async (userId: number, sendsBefore = 0) => {
  const ownerId = await ownerInWarsaw(userId);
  if (sendsBefore > 0) {
    await setTimeZone(userId);
  }
  scriptModel([
    { callTool: setScheduleToolName, input: scheduledTaskInput },
    { say: "This Reminder waits for your Approval." },
  ]);
  await askInOwnWords(userId, ownerId);
  await waitForSends(sendsBefore + 2);
  await waitForPending(ownerId, 1);
  const [approval] = await pendingApprovalsOf(ownerId);
  return {
    ownerId,
    id: approval?.pending_approval_id ?? "",
    messageId: Number(approval?.channel_message_id),
  };
};

const press = (
  userId: number,
  data: string,
  {
    messageId,
    pressId,
  }: { readonly messageId: number; readonly pressId?: string }
) =>
  telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      data,
      messageId,
      ...(pressId === undefined ? {} : { pressId }),
    })
  );

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeLastingTools.add("set_schedule").add("change_schedule");
});

describe("Approve or Reject with a button", { timeout: 40_000 }, () => {
  it("runs the approved call once, edits the message, records the answer, and answers with the outcome in a new message", async () => {
    const { ownerId, id, messageId } = await askForScheduledTask(9201, 1);
    const modelCalls = fakeModel.doGenerateCalls.length;
    scriptModel([{ say: "Your Reminder is set." }]);

    const response = await press(9201, `approve:${id}`, { messageId });
    expect(response.status).toBe(200);
    await waitForEdits(1);
    await waitForSends(4);
    await waitForInboxDone(ownerId);

    expect(
      await countOf(
        ownerId,
        "schedules WHERE set_by = 'owner' AND action != 'night_review'"
      )
    ).toBe(1);
    expect(fakeTelegram.pressAnswers).toEqual([
      { callback_query_id: expect.any(String) },
    ]);
    expect(fakeTelegram.edits.map((edit) => edit.body)).toEqual([
      {
        chat_id: 9201,
        message_id: messageId,
        link_preview_options: { is_disabled: true },
        text: `This waits for your Approval:\n${scheduledTaskSummary}\n${doneStatus}`,
        reply_markup: { inline_keyboard: [] },
      },
    ]);
    const [approval] = await pendingApprovalsOf(ownerId);
    expect(approval?.state).toBe("executed");
    expect(await journalOf(ownerId, "ApprovalAnswered")).toEqual([
      expect.objectContaining({ pendingApprovalId: id, answer: "approve" }),
    ]);
    expect(await journalOf(ownerId, "ApprovalRun")).toEqual([
      expect.objectContaining({ pendingApprovalId: id, result: "executed" }),
    ]);
    expect(await ownerScheduleSetEntries(ownerId)).toHaveLength(1);
    expect(await conversationTexts(ownerId)).toContainEqual({
      role: "assistant",
      content: `Approval ${id} (${setScheduleToolName}): approved, done`,
    });
    expect(await lastConversationEntry(ownerId)).toEqual({
      role: "assistant",
      content: "Your Reminder is set.",
    });
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls + 1);
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("Your Reminder is set.");
    expect(fakeTelegram.sent.at(-1)?.body.reply_markup).toBeUndefined();
  });

  it("answers a press at once while a slow Turn runs, answers it once, and runs the call after that Turn", async () => {
    const { ownerId, id, messageId } = await askForScheduledTask(9230, 1);
    scriptModel([{ say: "Slow answer." }, { say: "Your Reminder is set." }]);
    const callsBefore = fakeModel.doGenerateCalls.length;
    const releaseModel = holdModel(callsBefore);
    await telegramWebhook(
      textUpdate({ fromUserId: 9230, text: "what is up?", messageId: 900 })
    );
    await waitForTurnToWaitOnModel(callsBefore);

    await press(9230, `approve:${id}`, { messageId });
    await waitForPressAnswers(1);

    expect(fakeTelegram.pressAnswers).toEqual([
      { callback_query_id: expect.any(String), text: workingOnItNotice },
    ]);
    expect(
      await countOf(
        ownerId,
        "schedules WHERE set_by = 'owner' AND action != 'night_review'"
      )
    ).toBe(0);
    expect(await firstStateOf(ownerId)).toBe("pending");

    releaseModel();
    await waitForEdits(1);
    await waitForInboxDone(ownerId);

    expect(fakeTelegram.pressAnswers).toHaveLength(1);
    expect(await firstStateOf(ownerId)).toBe("executed");
    expect(
      await countOf(
        ownerId,
        "schedules WHERE set_by = 'owner' AND action != 'night_review'"
      )
    ).toBe(1);
  });

  it("runs nothing on Reject, shows Rejected, and names only the id, the tool, and the status of the untrusted Pending Approval in the Conversation", async () => {
    const { ownerId, id, messageId } = await askForScheduledTask(9202);

    await press(9202, `reject:${id}`, { messageId });
    await waitForEdits(1);
    await waitForInboxDone(ownerId);

    expect(
      await countOf(
        ownerId,
        "schedules WHERE set_by = 'owner' AND action != 'night_review'"
      )
    ).toBe(0);
    expect(fakeTelegram.edits[0]?.body.text).toBe(
      `This waits for your Approval:\n${scheduledTaskSummary}\n${rejectedStatus}`
    );
    expect(fakeTelegram.edits[0]?.body.reply_markup?.inline_keyboard).toEqual(
      []
    );
    const [approval] = await pendingApprovalsOf(ownerId);
    expect(approval?.state).toBe("rejected");
    expect(await journalOf(ownerId, "ApprovalRun")).toEqual([]);
    const entries = await conversationTexts(ownerId);
    expect(entries.slice(-2).map((entry) => entry.content)).toEqual([
      `Approval ${id} (${setScheduleToolName}): rejected`,
      rejectReplyText,
    ]);
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe(rejectReplyText);
  });

  it("sends no line for a Reject that comes after the expiry", async () => {
    const { ownerId, id, messageId } = await askForScheduledTask(9231);
    await rowsOf(
      ownerId,
      "UPDATE pending_approvals SET expires_at = '2000-01-01T00:00:00.000Z'"
    );
    const sentBefore = fakeTelegram.sent.length;

    await press(9231, `reject:${id}`, { messageId });
    await waitForPressAnswers(1);
    await waitForInboxDone(ownerId);

    expect(fakeTelegram.pressAnswers[0]).toMatchObject({ text: expiredNotice });
    expect(fakeTelegram.sent).toHaveLength(sentBefore);
  });

  it("sends no Event to the Personal Agent for a press from another Telegram user", async () => {
    const { ownerId, id, messageId } = await askForScheduledTask(9203);
    const inboxBefore = await countOf(ownerId, "inbox_events");

    const response = await press(9299, `approve:${id}`, { messageId });

    expect(response.status).toBe(200);
    expect(await countOf(ownerId, "inbox_events")).toBe(inboxBefore);
    expect(await firstStateOf(ownerId)).toBe("pending");
    expect(
      await countOf(
        ownerId,
        "schedules WHERE set_by = 'owner' AND action != 'night_review'"
      )
    ).toBe(0);
    expect(fakeTelegram.edits).toEqual([]);
    expect(fakeTelegram.pressAnswers).toEqual([]);
  });

  it("sends no Event to the Personal Agent for button data that is not an Approval answer", async () => {
    const { ownerId, id, messageId } = await askForScheduledTask(9209);
    const inboxBefore = await countOf(ownerId, "inbox_events");

    await press(9209, `approve:${id}x`, { messageId });
    await press(9209, `delete:${id}`, { messageId });

    expect(await countOf(ownerId, "inbox_events")).toBe(inboxBefore);
    expect(await firstStateOf(ownerId)).toBe("pending");
  });

  it("drops a duplicate callback by its callback query id", async () => {
    const { ownerId, id, messageId } = await askForScheduledTask(9204, 1);

    await press(9204, `approve:${id}`, { messageId, pressId: "press-dup" });
    await press(9204, `approve:${id}`, { messageId, pressId: "press-dup" });
    await waitForEdits(1);
    await waitForInboxDone(ownerId);

    expect(
      await countOf(ownerId, "inbox_events WHERE kind = 'ApprovalAnswered'")
    ).toBe(1);
    expect(fakeTelegram.pressAnswers).toHaveLength(1);
    expect(
      await countOf(
        ownerId,
        "schedules WHERE set_by = 'owner' AND action != 'night_review'"
      )
    ).toBe(1);
  });

  it("answers a second press with a notice and changes nothing", async () => {
    const { ownerId, id, messageId } = await askForScheduledTask(9205, 1);
    await press(9205, `approve:${id}`, { messageId });
    await waitForEdits(1);
    await waitForInboxDone(ownerId);

    await press(9205, `reject:${id}`, { messageId });
    await waitForPressAnswers(2);
    await waitForInboxDone(ownerId);

    expect(fakeTelegram.pressAnswers[1]).toEqual({
      callback_query_id: expect.any(String),
      text: alreadyAnsweredNotice,
    });
    expect(await firstStateOf(ownerId)).toBe("executed");
    expect(
      await countOf(
        ownerId,
        "schedules WHERE set_by = 'owner' AND action != 'night_review'"
      )
    ).toBe(1);
    expect(fakeTelegram.edits).toHaveLength(1);
    expect(fakeTelegram.sent.map(({ body }) => body.text)).not.toContain(
      rejectReplyText
    );
    expect(await journalOf(ownerId, "ApprovalAnswered")).toHaveLength(1);
  });

  it("shows the failure and never says done when the approved call fails", async () => {
    const ownerId = await addOwner(9206);
    fakeTool.failWith = "The word list is full";
    scriptModel([
      { callTool: fakeTool.name, input: { word: "dinner" } },
      { say: "This waits for your Approval." },
    ]);
    await askInOwnWords(9206, ownerId);
    await waitForSends(2);
    await waitForPending(ownerId, 1);
    const [approval] = await pendingApprovalsOf(ownerId);

    scriptModel([{ say: "Keeping the word failed: the list is full." }]);

    await press(9206, `approve:${approval?.pending_approval_id}`, {
      messageId: Number(approval?.channel_message_id),
    });
    await waitForEdits(1);
    await waitForSends(3);
    await waitForInboxDone(ownerId);

    const edited = fakeTelegram.edits[0]?.body.text ?? "";
    expect(edited).toContain(failedStatus(genericFailureReasonForOwner));
    expect(edited).not.toContain("The word list is full");
    expect(edited).not.toContain(doneStatus);
    expect(await firstApprovalOf(ownerId)).toMatchObject({
      state: "failed",
      result: genericFailureReasonForOwner,
    });
    expect(await journalOf(ownerId, "ApprovalRun")).toEqual([
      expect.objectContaining({
        result: "failed",
        reason: genericFailureReasonForOwner,
      }),
    ]);
    const promptSentToModel = JSON.stringify(
      fakeModel.doGenerateCalls.at(-1)?.prompt
    );
    expect(promptSentToModel).toContain(
      failedApprovedCallMessage(genericFailureReasonForOwner)
    );
    expect(promptSentToModel).toContain("The word list is full");
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe(
      "Keeping the word failed: the list is full."
    );
  });

  it("shows the Owner a reason with no tool name or model instruction when the Schedule was cancelled before the tap, and gives the reply Turn the full message", async () => {
    const ownerId = await ownerInWarsaw(9232);
    const [seeded] = await seedScheduledTasks(ownerId, 1);
    const scheduleId = seeded?.schedule.scheduleId ?? "";
    scriptModel([
      {
        callTool: changeScheduleToolName,
        input: movedScheduledTask(scheduleId),
      },
      { say: "This waits for your Approval." },
    ]);
    await askInOwnWords(9232, ownerId);
    await waitForSends(2);
    await waitForPending(ownerId, 1);
    const [approval] = await pendingApprovalsOf(ownerId);
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      state.storage.sql.exec("UPDATE schedules SET state = 'cancelled'");
    });
    scriptModel([{ say: "That Schedule is already cancelled." }]);

    await press(9232, `approve:${approval?.pending_approval_id}`, {
      messageId: Number(approval?.channel_message_id),
    });
    await waitForEdits(1);
    await waitForInboxDone(ownerId);

    const edited = fakeTelegram.edits[0]?.body.text ?? "";
    expect(edited).toContain(failedStatus(noActiveScheduleReasonForOwner));
    expect(edited).not.toContain(changeScheduleToolName);
    expect(edited).not.toContain("Tell the Owner");
    expect(edited).not.toContain(scheduleId);
    const promptSentToModel = JSON.stringify(
      fakeModel.doGenerateCalls.at(-1)?.prompt
    );
    expect(promptSentToModel).toContain(
      failedApprovedCallMessage(noActiveScheduleReasonForOwner)
    );
    expect(promptSentToModel).toContain(noActiveScheduleMessage(scheduleId));
  });

  it("runs nothing and says that the line changed when the Schedule changed after the offer", async () => {
    const ownerId = await ownerInWarsaw(9233);
    const [seeded] = await seedScheduledTasks(ownerId, 1);
    const scheduleId = seeded?.schedule.scheduleId ?? "";
    scriptModel([
      {
        callTool: changeScheduleToolName,
        input: movedScheduledTask(scheduleId),
      },
      { say: "This waits for your Approval." },
    ]);
    await askInOwnWords(9233, ownerId);
    await waitForSends(2);
    await waitForPending(ownerId, 1);
    const [approval] = await pendingApprovalsOf(ownerId);
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      state.storage.sql.exec("UPDATE schedules SET text = 'Call Ana later'");
    });
    const schedulesBefore = await rowsOf(
      ownerId,
      "SELECT * FROM schedules WHERE action != 'night_review'"
    );
    scriptModel([{ say: "The Schedule changed, so I changed nothing." }]);

    await press(9233, `approve:${approval?.pending_approval_id}`, {
      messageId: Number(approval?.channel_message_id),
    });
    await waitForEdits(1);
    await waitForInboxDone(ownerId);

    expect(
      await rowsOf(
        ownerId,
        "SELECT * FROM schedules WHERE action != 'night_review'"
      )
    ).toEqual(schedulesBefore);
    expect(await firstStateOf(ownerId)).toBe("failed");
    expect(fakeTelegram.edits[0]?.body.text).toContain(
      failedStatus(changedTargetReason)
    );
    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      changedTargetDetailForModel
    );
  });

  it("runs the ticked line when only the data of an unticked line changed", async () => {
    const ownerId = await ownerInWarsaw(9234);
    const seeded = await seedScheduledTasks(ownerId, 2);
    const scheduleIds = seeded.map(({ schedule }) => schedule.scheduleId);
    scriptModel([
      {
        callTools: scheduleIds.map((scheduleId) => ({
          tool: changeScheduleToolName,
          input: movedScheduledTask(scheduleId),
        })),
      },
      { say: "These wait for your Approval." },
    ]);
    await askInOwnWords(9234, ownerId);
    await waitForSends(2);
    await waitForPending(ownerId, 1);
    const [batch] = await pendingApprovalsOf(ownerId);
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      state.storage.sql.exec(
        "UPDATE schedules SET text = 'Call Ana later' WHERE schedule_id = ?",
        scheduleIds[1]
      );
    });
    scriptModel([{ say: "I moved the first one." }]);

    await press(9234, `run1:${batch?.pending_approval_id}`, {
      messageId: Number(batch?.channel_message_id),
    });
    await waitForEdits(1);
    await waitForInboxDone(ownerId);

    expect(await firstStateOf(ownerId)).toBe("executed");
    expect(fakeTelegram.edits[0]?.body.text).toContain("Approved 1 of 2, done");
  });

  it("lets each row of a message from before the Batch work on its own", async () => {
    const ownerId = await addOwner(9207);
    await setTimeZone(9207);
    scriptModel([
      {
        callTools: [
          { tool: setScheduleToolName, input: scheduledTaskInput },
          { tool: fakeTool.name, input: { word: "dinner" } },
        ],
      },
      { say: "These wait for your Approval." },
    ]);
    await askInOwnWords(9207, ownerId);
    await waitForSends(3);
    await waitForPending(ownerId, 1);
    await storedAsRowsFromBeforeTheBatch(ownerId);
    const [reminder, word] = await pendingApprovalsOf(ownerId);
    const messageId = Number(reminder?.channel_message_id);
    const wordSummary = 'Keep the word "dinner"';

    await press(9207, `approve:${reminder?.pending_approval_id}`, {
      messageId,
    });
    await waitForEdits(1);
    await waitForInboxDone(ownerId);

    expect(fakeTelegram.edits[0]?.body).toEqual({
      chat_id: 9207,
      message_id: messageId,
      link_preview_options: { is_disabled: true },
      text: `These wait for your Approval:\n1. ${scheduledTaskSummary}\n${doneStatus}\n2. ${wordSummary}`,
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "Approve 2",
              callback_data: `approve:${word?.pending_approval_id}`,
            },
            {
              text: "Reject 2",
              callback_data: `reject:${word?.pending_approval_id}`,
            },
            {
              text: "Details 2",
              callback_data: `details:${word?.pending_approval_id}`,
            },
          ],
        ],
      },
    });
    expect(fakeTool.kept).toEqual([]);

    await press(9207, `reject:${word?.pending_approval_id}`, { messageId });
    await waitForEdits(2);
    await waitForInboxDone(ownerId);

    expect(fakeTelegram.edits[1]?.body).toEqual({
      chat_id: 9207,
      message_id: messageId,
      link_preview_options: { is_disabled: true },
      text: `These wait for your Approval:\n1. ${scheduledTaskSummary}\n${doneStatus}\n2. ${wordSummary}\n${rejectedStatus}`,
      reply_markup: { inline_keyboard: [] },
    });
    expect(await statesOf(ownerId)).toEqual(["executed", "rejected"]);
    expect(
      await countOf(
        ownerId,
        "schedules WHERE set_by = 'owner' AND action != 'night_review'"
      )
    ).toBe(1);
    expect(fakeTool.kept).toEqual([]);
  });

  it("runs the approved call when Telegram never answers the press", async () => {
    const { ownerId, id, messageId } = await askForScheduledTask(9210, 1);
    const releasePressAnswer = fakeTelegram.holdPressAnswers();

    await press(9210, `approve:${id}`, { messageId });
    await advanceWhile(waitForEdits(1));
    await waitForInboxDone(ownerId);
    releasePressAnswer();

    expect(
      await countOf(
        ownerId,
        "schedules WHERE set_by = 'owner' AND action != 'night_review'"
      )
    ).toBe(1);
    expect(await firstStateOf(ownerId)).toBe("executed");
    expect(fakeTelegram.edits[0]?.body.text).toContain(doneStatus);
  });

  it("does not run the call twice after a reset during the approved run", async () => {
    const { ownerId, id, messageId } = await askForScheduledTask(9208, 1);
    const releaseEdit = fakeTelegram.holdEdits();

    scriptModel([{ say: "Your Reminder is set." }]);

    await press(9208, `approve:${id}`, { messageId });
    await waitForEdits(1);
    await abortAllDurableObjects();
    releaseEdit();
    await runDurableObjectAlarm(await agentOf(ownerId));
    await waitForEdits(2);
    await waitForSends(4);
    await waitForInboxDone(ownerId);

    expect(
      await countOf(
        ownerId,
        "schedules WHERE set_by = 'owner' AND action != 'night_review'"
      )
    ).toBe(1);
    expect(await ownerScheduleSetEntries(ownerId)).toHaveLength(1);
    expect(await journalOf(ownerId, "ApprovalRun")).toHaveLength(1);
    expect(fakeTelegram.edits[1]?.body.text).toContain(doneStatus);
    expect(fakeTelegram.pressAnswers).toHaveLength(1);
    expect(
      fakeTelegram.sent.filter(
        (request) => request.body.text === "Your Reminder is set."
      )
    ).toHaveLength(1);
    expect(
      fakeMetrics.frictionDataPoints.filter(
        ({ blobs }) => blobs?.[0] === "approval_answer"
      )
    ).toHaveLength(1);
  });
});
