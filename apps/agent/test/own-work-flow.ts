import { expect, vi } from "vitest";

import { fakeJobModel } from "./fake-job-model.ts";
import { fakeLookModel } from "./fake-look-model.ts";
import {
  fakeBrowser,
  fakeGoalReviewModel,
  fakeMcpServer,
  fakeMemoryReviewModel,
  fakeModel,
  fakeOutcomeReviewModel,
  fakeReminderCheckModel,
  fakeTelegram,
  fakeWebSearch,
} from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

export const modelCalls = () =>
  [
    fakeModel,
    fakeLookModel,
    fakeJobModel,
    fakeMemoryReviewModel,
    fakeGoalReviewModel,
    fakeOutcomeReviewModel,
    fakeReminderCheckModel,
  ].reduce((total, model) => total + model.doGenerateCalls.length, 0);

export const everyCall = () => ({
  model: modelCalls(),
  service: fakeMcpServer.calls.length,
  search: fakeWebSearch.queries.length,
  page: fakeBrowser.reads.length,
  sent: fakeTelegram.sent.length,
});

const sendsCommand = async (userId: number, text: string) => {
  const sent = fakeTelegram.sent.length;
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sent),
    { timeout: 10_000 }
  );
};

export const pauses = (userId: number) => sendsCommand(userId, "/pause");

export const resumes = (userId: number) => sendsCommand(userId, "/resume");

export const resumedAMinuteAgo = (ownerId: string) =>
  rowsOf(
    ownerId,
    `UPDATE owner_preferences SET changed_at = '${new Date(Date.now() - 60_000).toISOString()}' WHERE key = 'own_work'`
  );

export const ownWorkOf = async (ownerId: string) => {
  const [row] = await rowsOf<{ value: string }>(
    ownerId,
    "SELECT value FROM owner_preferences WHERE key = 'own_work'"
  );
  return row?.value;
};

export const tapsLast = (userId: number, label: string, messageId: number) => {
  const button = fakeTelegram.sent
    .flatMap(({ body }) => body.reply_markup?.inline_keyboard.flat() ?? [])
    .findLast(({ text }) => text === label);
  return telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      messageId,
      data: button?.callback_data ?? "",
    })
  );
};

export const pendingEvents = (ownerId: string) =>
  rowsOf<{ event_id: string }>(
    ownerId,
    "SELECT event_id FROM inbox_events WHERE state = 'pending'"
  );
