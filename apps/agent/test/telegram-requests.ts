import { createExecutionContext, env } from "cloudflare:test";

import worker from "../src/index.ts";
import { fakeMetrics } from "./fakes.ts";

let nextUpdateId = 1000;

export const textUpdate = ({
  fromUserId,
  text,
  messageId = 77,
  forwardOrigin,
  replyToMessageId,
}: {
  readonly fromUserId: number;
  readonly text: string;
  readonly messageId?: number;
  readonly forwardOrigin?: object;
  readonly replyToMessageId?: number;
}) => {
  nextUpdateId += 1;
  return {
    update_id: nextUpdateId,
    message: {
      message_id: messageId,
      date: 1_794_000_000,
      chat: { id: fromUserId, type: "private" },
      from: { id: fromUserId, is_bot: false, first_name: "Owner" },
      text,
      ...(forwardOrigin === undefined ? {} : { forward_origin: forwardOrigin }),
      ...(replyToMessageId === undefined
        ? {}
        : { reply_to_message: { message_id: replyToMessageId } }),
    },
  };
};

export const pressUpdate = ({
  fromUserId,
  data,
  messageId,
  pressId = `press-${nextUpdateId + 1}`,
  chatId = fromUserId,
}: {
  readonly fromUserId: number;
  readonly data: string;
  readonly messageId: number;
  readonly pressId?: string;
  readonly chatId?: number;
}) => {
  nextUpdateId += 1;
  return {
    update_id: nextUpdateId,
    callback_query: {
      id: pressId,
      from: { id: fromUserId, is_bot: false, first_name: "Owner" },
      message: {
        message_id: messageId,
        date: 1_794_000_000,
        chat: { id: chatId, type: "private" },
        text: "This waits for your Approval:",
      },
      chat_instance: "chat-instance-1",
      data,
    },
  };
};

export const sendToEdge = (request: Parameters<typeof worker.fetch>[0]) =>
  worker.fetch(
    request,
    { ...env, OPERATOR_METRICS: fakeMetrics.dataset },
    createExecutionContext()
  );

export const telegramWebhook = (
  update: unknown,
  secret: string | null = env.TELEGRAM_WEBHOOK_SECRET
) =>
  sendToEdge(
    new Request("https://agent.test/telegram/webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(secret === null
          ? {}
          : { "X-Telegram-Bot-Api-Secret-Token": secret }),
      },
      body: JSON.stringify(update),
    })
  );

export const addOwnerRequest = (
  telegramUserId: number,
  token: string | null = env.OPERATOR_TOKEN
) =>
  sendToEdge(
    new Request("https://agent.test/operator/owners", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify({ telegramUserId }),
    })
  );

export const addOwner = async (telegramUserId: number) => {
  const response = await addOwnerRequest(telegramUserId);
  if (response.status === 409) {
    throw new Error(
      `Telegram user id ${telegramUserId} already belongs to an Owner of this test file. Give each test its own Telegram user id.`
    );
  }
  const body = await response.json<{ ownerId: string }>();
  return body.ownerId;
};
