import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { expiredStatus } from "../src/approval/approval-status.ts";
import { approvalCallbackData } from "../src/channels/telegram/approval-callback-data.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { advanceUntil, advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeLastingTools,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";
import {
  scheduledTaskRequest,
  seedUntrustedHistory,
} from "./untrusted-history.ts";

interface ApprovalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  state: string;
  created_at: string;
  expires_at: string;
  remind_at: string | null;
  channel_message_id: string;
}

const summary =
  'Set Scheduled Task "Call Ana about dinner", Thu 26 Nov 2099, 09:00';

const reminderCard = `This waits for your Approval:\n${summary}`;

const hourMillis = 60 * 60 * 1000;

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const approvalOf = async (ownerId: string) => {
  const [row] = await rowsOf<ApprovalRow>(
    ownerId,
    "SELECT * FROM pending_approvals"
  );
  return row as ApprovalRow;
};

const journalCountOf = async (ownerId: string, kind: string) => {
  const rows = await rowsOf<{ kind: string }>(
    ownerId,
    "SELECT kind FROM journal_entries"
  );
  return rows.filter((row) => row.kind === kind).length;
};

const fireTheAlarm = async (ownerId: string) => {
  const agent = await agentOf(ownerId);
  await advanceWhile(
    runInDurableObject(agent, (instance) => instance.fireDueSchedules())
  );
};

const jumpTo = async (ownerId: string, instant: number) => {
  vi.setSystemTime(instant);
  await fireTheAlarm(ownerId);
};

const reminders = () =>
  fakeTelegram.sent.filter(({ body }) =>
    String(body.text).startsWith("Reminder:")
  );

const askAt = async (userId: number, instant: string) => {
  vi.setSystemTime(Date.parse(instant));
  const ownerId = await ownerInWarsaw(userId);
  scriptModel([
    {
      callTool: setScheduleToolName,
      input: {
        action: { _tag: "RunPrompt", prompt: "Call Ana about dinner" },
        localDueTime: "2099-11-26T09:00",
        ownerAskedForSchedule: true,
      },
    },
    { say: "This waits for your Approval." },
  ]);
  await seedUntrustedHistory(ownerId);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: scheduledTaskRequest })
  );
  await advanceUntil(async () => {
    const row = await approvalOf(ownerId);
    expect(row?.state).toBe("pending");
  });
  const approval = await approvalOf(ownerId);
  return {
    ownerId,
    approval,
    createdAt: Date.parse(approval.created_at),
    sentBefore: fakeTelegram.sent.length,
  };
};

const press = (userId: number, id: string, messageId: number) =>
  telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      data: approvalCallbackData("approve", id),
      messageId,
    })
  );

const waitForState = (ownerId: string, state: string) =>
  advanceUntil(async () => {
    const row = await approvalOf(ownerId);
    expect(row.state).toBe(state);
  });

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeLastingTools.add("set_schedule").add("change_schedule");
});

describe("the reminder before a card expires", { timeout: 40_000 }, () => {
  it("sends one reminder at 18 h of a 24 h card, and a press on it answers the card and edits both messages", async () => {
    const { ownerId, approval, createdAt, sentBefore } = await askAt(
      7501,
      "2027-01-12T17:00:00.000Z"
    );

    await jumpTo(ownerId, createdAt + 18 * hourMillis - 60_000);
    expect(reminders()).toEqual([]);

    await jumpTo(ownerId, createdAt + 18 * hourMillis + 1000);
    await jumpTo(ownerId, createdAt + 19 * hourMillis);

    expect(reminders()).toHaveLength(1);
    const [text, card, ...rest] = fakeTelegram.sent.slice(sentBefore);
    expect(rest).toEqual([]);
    expect(text?.body.text).toContain("It expires");
    expect(card?.body.text).toBe(reminderCard);
    expect(JSON.stringify(card?.body.reply_markup)).toContain(
      approvalCallbackData("approve", approval.pending_approval_id)
    );
    expect(await journalCountOf(ownerId, "ApprovalReminded")).toBe(1);

    const [stored] = await rowsOf<{ reminder_message_ids: string }>(
      ownerId,
      "SELECT reminder_message_ids FROM pending_approvals"
    );
    const reminderMessageId = Number(
      JSON.parse(stored?.reminder_message_ids ?? "{}").telegram
    );
    await press(7501, approval.pending_approval_id, reminderMessageId);
    await waitForState(ownerId, "executed");

    await advanceUntil(() => {
      const edited = fakeTelegram.edits.map(({ body }) => body);
      for (const messageId of [
        reminderMessageId,
        Number(approval.channel_message_id),
      ]) {
        expect(edited).toContainEqual(
          expect.objectContaining({ message_id: messageId })
        );
      }
    });
    expect(await journalCountOf(ownerId, "ApprovalAnswered")).toBe(1);
  });

  it("waits for the end of Quiet Hours when 18 h falls inside them, and the expiry edits the reminder", async () => {
    const { ownerId, createdAt, sentBefore } = await askAt(
      7502,
      "2027-01-12T12:00:00.000Z"
    );

    await jumpTo(ownerId, createdAt + 18 * hourMillis + 1000);

    expect(fakeTelegram.sent).toHaveLength(sentBefore);
    const held = await approvalOf(ownerId);
    expect(held.remind_at).toBe("2027-01-13T07:00:00.000Z");

    await jumpTo(ownerId, Date.parse("2027-01-13T07:00:01.000Z"));
    expect(reminders()).toHaveLength(1);

    await jumpTo(ownerId, createdAt + 25 * hourMillis);

    const expired = fakeTelegram.edits.filter(({ body }) =>
      String(body.text).endsWith(expiredStatus)
    );
    expect(expired).toHaveLength(2);
    expect(reminders()).toHaveLength(1);
  });

  it("sends no reminder for an answered card", async () => {
    const { ownerId, approval, createdAt } = await askAt(
      7503,
      "2027-01-12T17:00:00.000Z"
    );
    await press(
      7503,
      approval.pending_approval_id,
      Number(approval.channel_message_id)
    );
    await waitForState(ownerId, "executed");

    await jumpTo(ownerId, createdAt + 18 * hourMillis + 1000);

    expect(reminders()).toEqual([]);
  });

  it.each([
    { state: "withdrawn", telegramUserId: 7504, afterHours: 18.5 },
    { state: "expired", telegramUserId: 7505, afterHours: 25 },
  ])(
    "sends no reminder for a $state card",
    async ({ state, telegramUserId, afterHours }) => {
      const { ownerId, createdAt } = await askAt(
        telegramUserId,
        "2027-01-12T17:00:00.000Z"
      );
      if (state === "withdrawn") {
        await rowsOf(
          ownerId,
          "UPDATE pending_approvals SET state = 'withdrawn'"
        );
      }

      await jumpTo(ownerId, createdAt + afterHours * hourMillis);

      expect(reminders()).toEqual([]);
      const row = await approvalOf(ownerId);
      expect(row.state).toBe(state);
    }
  );
});
