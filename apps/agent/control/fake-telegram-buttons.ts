import type { IncomingMessage, ServerResponse } from "node:http";

import { Effect, Queue, Schema } from "effect";

import { readBody, sendJson } from "./fake-http.ts";

export const FakeButtonSchema = Schema.Struct({
  text: Schema.String,
  callback_data: Schema.optionalKey(Schema.String),
  login_url: Schema.optionalKey(Schema.Struct({ url: Schema.String })),
  web_app: Schema.optionalKey(Schema.Struct({ url: Schema.String })),
});

export type FakeTelegramButton = typeof FakeButtonSchema.Type;

export const ReplyMarkupSchema = Schema.Struct({
  inline_keyboard: Schema.Array(Schema.Array(FakeButtonSchema)),
});

export interface FakeTelegramEdit {
  readonly messageId: number;
  readonly text: string;
  readonly buttons: readonly FakeTelegramButton[];
}

export interface FakeTelegramKeyboardEdit {
  readonly messageId: number;
  readonly buttons: readonly FakeTelegramButton[];
}

export interface FakeTelegramDocument {
  readonly fileName: string;
  readonly content: string;
  readonly bytes: Uint8Array;
}

const EditBodySchema = Schema.Struct({
  message_id: Schema.Number,
  text: Schema.String,
  reply_markup: Schema.optionalKey(ReplyMarkupSchema),
});

const KeyboardEditBodySchema = Schema.Struct({
  message_id: Schema.Number,
  reply_markup: ReplyMarkupSchema,
});

const documentPath = /^\/telegram\/bot[^/]+\/sendDocument$/u;
const editPath = /^\/telegram\/bot[^/]+\/editMessageText$/u;
const keyboardEditPath = /^\/telegram\/bot[^/]+\/editMessageReplyMarkup$/u;
const pressAnswerPath = /^\/telegram\/bot[^/]+\/answerCallbackQuery$/u;

const rawBodyOf = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.from(chunk as Buffer));
  }
  return Buffer.concat(chunks);
};

export const formOf = async (request: IncomingMessage) =>
  new Response(await rawBodyOf(request), {
    headers: { "Content-Type": request.headers["content-type"] ?? "" },
  }).formData();

const documentOf = async (request: IncomingMessage) => {
  const form = await formOf(request);
  const file = form.get("document");
  if (file === null || typeof file === "string") {
    throw new Error("sendDocument has no document");
  }
  return {
    fileName: file.name,
    content: await file.text(),
    bytes: new Uint8Array(await file.arrayBuffer()),
  };
};

export const fakeTelegramButtons = Effect.fnUntraced(
  function* fakeTelegramButtons() {
    const edits = yield* Queue.unbounded<FakeTelegramEdit>();
    const madeEdits: FakeTelegramEdit[] = [];
    const documents = yield* Queue.unbounded<FakeTelegramDocument>();
    const sentDocuments: FakeTelegramDocument[] = [];
    const keyboards = yield* Queue.unbounded<FakeTelegramKeyboardEdit>();

    const answer = async (
      request: IncomingMessage,
      response: ServerResponse
    ) => {
      const path = request.url ?? "";
      if (documentPath.test(path)) {
        const sent = await documentOf(request);
        sentDocuments.push(sent);
        Queue.offerUnsafe(documents, sent);
      } else if (editPath.test(path)) {
        const edit = Schema.decodeUnknownSync(EditBodySchema)(
          await readBody(request)
        );
        const made = {
          messageId: edit.message_id,
          text: edit.text,
          buttons: edit.reply_markup?.inline_keyboard.flat() ?? [],
        };
        madeEdits.push(made);
        Queue.offerUnsafe(edits, made);
      } else if (keyboardEditPath.test(path)) {
        const edit = Schema.decodeUnknownSync(KeyboardEditBodySchema)(
          await readBody(request)
        );
        Queue.offerUnsafe(keyboards, {
          messageId: edit.message_id,
          buttons: edit.reply_markup.inline_keyboard.flat(),
        });
      } else if (!pressAnswerPath.test(path)) {
        return false;
      }
      sendJson(response, 200, { ok: true, result: { message_id: 1 } });
      return true;
    };

    return {
      answer,
      nextEdit: Queue.take(edits),
      edits: () => [...madeEdits],
      nextDocument: Queue.take(documents),
      documents: () => [...sentDocuments],
      nextKeyboard: Queue.take(keyboards),
    };
  }
);
