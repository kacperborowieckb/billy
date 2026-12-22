import type { IncomingMessage, ServerResponse } from "node:http";

import { Effect, Queue, Schema } from "effect";

import { sendJson } from "./fake-http.ts";
import { formOf, ReplyMarkupSchema } from "./fake-telegram-buttons.ts";
import type { FakeTelegramButton } from "./fake-telegram-buttons.ts";

export interface FakeTelegramMessage {
  readonly messageId?: number;
  readonly buttons?: readonly FakeTelegramButton[];
  readonly chatId: number;
  readonly text: string;
  readonly replyToMessageId: number | undefined;
  readonly chatActionsBefore?: number;
}

const SendMessageBodySchema = Schema.Struct({
  chat_id: Schema.Number,
  text: Schema.String,
  reply_parameters: Schema.optionalKey(
    Schema.Struct({ message_id: Schema.Number })
  ),
  reply_markup: Schema.optionalKey(ReplyMarkupSchema),
});

const sendPhotoPath = /^\/telegram\/bot[^/]+\/sendPhoto$/u;

const photoOf = async (request: IncomingMessage) => {
  const form = await formOf(request);
  const photo = form.get("photo");
  const caption = form.get("caption");
  if (photo === null || typeof photo === "string" || photo.size === 0) {
    throw new Error("sendPhoto has no photo");
  }
  return {
    chatId: Number(form.get("chat_id")),
    text: `[Photo] ${typeof caption === "string" ? caption : ""}`,
    replyToMessageId: undefined,
  };
};

export const fakeTelegramMessages = Effect.fnUntraced(
  function* fakeTelegramMessages(countChatActions: () => number) {
    const queue = yield* Queue.unbounded<FakeTelegramMessage>();
    const sent: FakeTelegramMessage[] = [];
    let nextMessageId = 1;

    const answerWith = (
      message: Omit<FakeTelegramMessage, "messageId" | "chatActionsBefore">,
      response: ServerResponse
    ) => {
      nextMessageId += 1;
      const shown = {
        ...message,
        messageId: nextMessageId,
        chatActionsBefore: countChatActions(),
      };
      sent.push(shown);
      Queue.offerUnsafe(queue, shown);
      sendJson(response, 200, {
        ok: true,
        result: { message_id: nextMessageId },
      });
    };

    const answerMessage = (body: unknown, response: ServerResponse) => {
      const message = Schema.decodeUnknownSync(SendMessageBodySchema)(body);
      answerWith(
        {
          buttons: message.reply_markup?.inline_keyboard.flat() ?? [],
          chatId: message.chat_id,
          text: message.text,
          replyToMessageId: message.reply_parameters?.message_id,
        },
        response
      );
    };

    const answerPhoto = async (
      request: IncomingMessage,
      response: ServerResponse
    ) => {
      if (!sendPhotoPath.test(request.url ?? "")) {
        return false;
      }
      answerWith(await photoOf(request), response);
      return true;
    };

    return {
      answerMessage,
      answerPhoto,
      next: Queue.take(queue),
      sent: () => [...sent],
    };
  }
);
