import type { IncomingMessage, ServerResponse } from "node:http";

import { Effect, Queue, Schema } from "effect";

import { sendJson } from "./fake-http.ts";
import { formOf, ReplyMarkupSchema } from "./fake-telegram-buttons.ts";
import type { FakeTelegramButton } from "./fake-telegram-buttons.ts";

export interface FakeTelegramMessage {
  readonly messageId?: number;
  readonly buttons?: readonly FakeTelegramButton[];
  readonly opensReply?: boolean;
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
  reply_markup: Schema.optionalKey(
    Schema.Union([
      ReplyMarkupSchema,
      Schema.Struct({ force_reply: Schema.Literal(true) }),
    ])
  ),
});

const sendPhotoPath = /^\/telegram\/bot[^/]+\/sendPhoto$/u;

const decodeReplyMarkup = Schema.decodeUnknownSync(
  Schema.fromJsonString(ReplyMarkupSchema)
);

const photoOf = async (request: IncomingMessage) => {
  const form = await formOf(request);
  const photo = form.get("photo");
  const caption = form.get("caption");
  const markup = form.get("reply_markup");
  if (photo === null || typeof photo === "string" || photo.size === 0) {
    throw new Error("sendPhoto has no photo");
  }
  return {
    chatId: Number(form.get("chat_id")),
    buttons:
      markup === null ? [] : decodeReplyMarkup(markup).inline_keyboard.flat(),
    text: `[Photo] ${typeof caption === "string" ? caption : ""}`,
    replyToMessageId: undefined,
  };
};

const sendMediaGroupPath = /^\/telegram\/bot[^/]+\/sendMediaGroup$/u;

const MediaSchema = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      media: Schema.String,
      caption: Schema.optionalKey(Schema.String),
    })
  )
);

const albumOf = async (request: IncomingMessage) => {
  const form = await formOf(request);
  const album = Schema.decodeUnknownSync(MediaSchema)(form.get("media"));
  return album.map(({ media, caption = "" }, index) => {
    const photo = form.get(media.replace("attach://", ""));
    if (photo === null || typeof photo === "string" || photo.size === 0) {
      throw new Error("sendMediaGroup has no photo");
    }
    return {
      chatId: Number(form.get("chat_id")),
      text: `[Album ${index + 1} of ${album.length}] ${caption}`,
      replyToMessageId: undefined,
    };
  });
};

export const fakeTelegramMessages = Effect.fnUntraced(
  function* fakeTelegramMessages(countChatActions: () => number) {
    const queue = yield* Queue.unbounded<FakeTelegramMessage>();
    const sent: FakeTelegramMessage[] = [];
    let nextMessageId = 1;

    const recorded = (
      message: Omit<FakeTelegramMessage, "messageId" | "chatActionsBefore">
    ) => {
      nextMessageId += 1;
      const shown = {
        ...message,
        messageId: nextMessageId,
        chatActionsBefore: countChatActions(),
      };
      sent.push(shown);
      Queue.offerUnsafe(queue, shown);
      return { message_id: nextMessageId };
    };

    const answerWith = (
      message: Parameters<typeof recorded>[0],
      response: ServerResponse
    ) => sendJson(response, 200, { ok: true, result: recorded(message) });

    const answerMessage = (body: unknown, response: ServerResponse) => {
      const message = Schema.decodeUnknownSync(SendMessageBodySchema)(body);
      const markup = message.reply_markup ?? { inline_keyboard: [] };
      answerWith(
        {
          ...("force_reply" in markup
            ? { opensReply: true }
            : { buttons: markup.inline_keyboard.flat() }),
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
      if (sendMediaGroupPath.test(request.url ?? "")) {
        const album = await albumOf(request);
        sendJson(response, 200, { ok: true, result: album.map(recorded) });
        return true;
      }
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
