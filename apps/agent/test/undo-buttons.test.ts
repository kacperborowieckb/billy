import { clientFrameText } from "@repo/contracts/device-socket";
import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  alreadyUndonePressNotice,
  changedSincePressNotice,
  undonePressNotice,
} from "../src/personal-agent/undo-press.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { deviceClient, newClientMessageId } from "./device-client.ts";
import { earlierVersionSent } from "./earlier-undo-message.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeBurstWait,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { withTold } from "./receipt-lines.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) => state.storage.sql.exec<Row>(query).toArray()
  );

const idleInbox = (ownerId: string) =>
  advanceUntil(async () =>
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );

const reminderOf = (text: string) => ({
  tool: schedulesToolName,
  input: {
    op: "set",
    action: { _tag: "SendText", text },
    localDueTime: "2099-01-01T09:00",
  },
});

const lineOf = (reminder: string) => `Done: Reminder "${reminder}", Thu 09:00`;

const setTwoReminders = async (userId: number, ownerId: string) => {
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  scriptModel([
    { callTools: [reminderOf("Pay Ana"), reminderOf("Call Bo")] },
    { say: "Set." },
  ]);
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text: "Pay the invoice",
      messageId: 78,
      forwardOrigin: {
        type: "user",
        sender_user: { id: 5, is_bot: false, first_name: "Ana" },
        date: 1_794_000_000,
      },
    })
  );
  await telegramWebhook(textUpdate({ fromUserId: userId, text: "remind me" }));
  await idleInbox(ownerId);
  const reply = fakeTelegram.sent.at(-1)?.body;
  const messageId = await earlierVersionSent(ownerId, {
    text: `Set.\n\n${lineOf("Pay Ana")}\n${lineOf("Call Bo")}`,
    offers: [
      { receiptItemId: "u1", lines: [lineOf("Pay Ana")] },
      { receiptItemId: "u2", lines: [lineOf("Call Bo")] },
    ],
  });
  return { messageId, reply, earlier: fakeTelegram.sent.at(-1)?.body };
};

const activeReminders = async (ownerId: string) => {
  const rows = await rowsOf<{ text: string }>(
    ownerId,
    "SELECT text FROM schedules WHERE state = 'active' AND text IN ('Pay Ana', 'Call Bo')"
  );
  return rows.map(({ text }) => text);
};

interface UndoTap {
  readonly userId: number;
  readonly ownerId: string;
  readonly messageId: number;
}

const tapUndo = async (
  { userId, ownerId, messageId }: UndoTap,
  receiptItemId: string
) => {
  await telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      data: `undo:${receiptItemId}`,
      messageId,
    })
  );
  await idleInbox(ownerId);
  return fakeTelegram.pressAnswers.at(-1)?.text;
};

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeApp.useMobileChannel();
});

describe(
  "the Undo button in a message of an earlier version",
  { timeout: 60_000 },
  () => {
    it("puts back exactly that change once, in both copies", async () => {
      const userId = 8671;
      const ownerId = await ownerInWarsaw(userId);
      const { messageId, reply, earlier } = await setTwoReminders(
        userId,
        ownerId
      );
      expect(reply?.text).toBe(
        withTold(
          "Set.",
          'I set the reminder "Pay Ana" for Thu 09:00.',
          'I set the reminder "Call Bo" for Thu 09:00.'
        )
      );
      expect(reply?.reply_markup).toBeUndefined();
      expect(earlier?.reply_markup?.inline_keyboard).toEqual([
        [
          {
            text: 'Undo: Reminder "Pay Ana", Thu 09:00',
            callback_data: "undo:u1",
          },
        ],
        [
          {
            text: 'Undo: Reminder "Call Bo", Thu 09:00',
            callback_data: "undo:u2",
          },
        ],
      ]);

      expect(await tapUndo({ userId, ownerId, messageId }, "u1")).toBe(
        undonePressNotice
      );

      expect(await activeReminders(ownerId)).toEqual(["Call Bo"]);
      expect(fakeTelegram.edits.at(-1)?.body).toMatchObject({
        message_id: messageId,
        text: 'Set.\n\nUndone: Reminder "Pay Ana", Thu 09:00\nDone: Reminder "Call Bo", Thu 09:00',
        reply_markup: {
          inline_keyboard: [[{ callback_data: "undo:u2" }]],
        },
      });
      const app = await deviceClient(ownerId);
      const { items } = await app.read({ _tag: "ReadNewest" });
      const appCopy = items.find(
        (item) => item._tag === "BillyText" && item.undoButtons !== undefined
      );
      expect(
        items.findLast((item) => item._tag === "BillyTextEdited")
      ).toMatchObject({
        editsItemId: appCopy?.itemId,
        text: expect.stringContaining('Undone: Reminder "Pay Ana"'),
        undoButtons: [{ receiptItemId: "u2" }],
      });

      expect(await tapUndo({ userId, ownerId, messageId }, "u1")).toBe(
        alreadyUndonePressNotice
      );
      expect(await activeReminders(ownerId)).toEqual(["Call Bo"]);

      const pressId = newClientMessageId();
      app.socket.send(
        clientFrameText({
          _tag: "PressUndo",
          pressId,
          itemId: appCopy?.itemId ?? "",
          receiptItemId: "u2",
        })
      );
      expect(await app.pressAnswerOf(pressId)).toMatchObject({
        notice: undonePressNotice,
      });
      await idleInbox(ownerId);
      expect(await activeReminders(ownerId)).toEqual([]);
      expect(fakeTelegram.edits.at(-1)?.body).toMatchObject({
        text: 'Set.\n\nUndone: Reminder "Pay Ana", Thu 09:00\nUndone: Reminder "Call Bo", Thu 09:00',
        reply_markup: { inline_keyboard: [] },
      });
    });

    it("changes nothing when the change was changed after", async () => {
      const userId = 8672;
      const ownerId = await ownerInWarsaw(userId);
      const { messageId } = await setTwoReminders(userId, ownerId);
      await runInDurableObject(
        await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
        (_, state) => {
          state.storage.sql.exec(
            "UPDATE schedules SET changed_at = '2098-01-01T00:00:00.000Z' WHERE text = 'Pay Ana'"
          );
        }
      );

      expect(await tapUndo({ userId, ownerId, messageId }, "u1")).toBe(
        changedSincePressNotice
      );

      expect(await activeReminders(ownerId)).toEqual(["Pay Ana", "Call Bo"]);
      expect(fakeTelegram.edits).toEqual([]);
    });
  }
);
