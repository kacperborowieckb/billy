import { Effect, Schema } from "effect";

import type {
  ApprovalMessageEdit,
  ApprovalPressAnswer,
  Delivery,
  LineSelectionEdit,
  OutgoingDocument,
  OutgoingFile,
  UndoMessageEdit,
} from "../channel.ts";
import { textWithUndoneLines } from "../undo-offer.ts";
import { editedApprovalBlockOf } from "./approval-keyboard.ts";
import type { InlineKeyboard } from "./approval-keyboard.ts";
import { lineSelectionKeyboardOf } from "./batch-keyboard.ts";
import { failed, noLinkPreview } from "./telegram-send.ts";
import type { TelegramConfig } from "./telegram-send.ts";
import { telegramParts, telegramTextLimit } from "./telegram-text.ts";
import { undoKeyboardOf } from "./undo-keyboard.ts";

const telegramRequest = (
  config: TelegramConfig,
  method: string,
  body: object
) =>
  new Request(`${config.apiUrl}/bot${config.botToken}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const AnswerResponseSchema = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true) }),
  Schema.Struct({
    ok: Schema.Literal(false),
    description: Schema.optionalKey(Schema.String),
  }),
]);

const editDeliveryFrom = (response: Response, channelMessageId: string) =>
  Effect.tryPromise(() => response.json()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(AnswerResponseSchema)),
    Effect.map((answer): Delivery =>
      answer.ok || answer.description?.includes("message is not modified")
        ? { _tag: "Confirmed", channelMessageId }
        : failed(
            `Telegram refused the edit (${response.status}): ${answer.description ?? "no description"}`
          )
    ),
    Effect.orElseSucceed(() =>
      failed(`Telegram answered ${response.status} without a result`)
    )
  );

interface EditedMessage {
  readonly conversationId: string;
  readonly channelMessageId: string;
  readonly text: string;
  readonly keyboard: InlineKeyboard;
}

const editMessageText = (config: TelegramConfig, message: EditedMessage) =>
  Effect.tryPromise((signal) =>
    (config.fetch ?? fetch)(
      new Request(
        telegramRequest(config, "editMessageText", {
          chat_id: Number(message.conversationId),
          message_id: Number(message.channelMessageId),
          text: message.text,
          ...noLinkPreview,
          reply_markup: { inline_keyboard: message.keyboard },
        }),
        { signal }
      )
    )
  ).pipe(
    Effect.matchEffect({
      onFailure: () => Effect.succeed(failed("Telegram could not be reached")),
      onSuccess: (response) =>
        editDeliveryFrom(response, message.channelMessageId),
    })
  );

export const editApprovalMessage =
  (config: TelegramConfig) => (edit: ApprovalMessageEdit) =>
    editMessageText(config, {
      conversationId: edit.conversationId,
      channelMessageId: edit.channelMessageId,
      ...editedApprovalBlockOf(
        edit.turnApprovals,
        edit.channelMessageId,
        telegramTextLimit
      ),
    });

export const editUndoMessage =
  (config: TelegramConfig) => (edit: UndoMessageEdit) =>
    editMessageText(config, {
      conversationId: edit.conversationId,
      channelMessageId: edit.channelMessageId,
      text: textWithUndoneLines(
        telegramParts(edit.text).at(-1) ?? edit.text,
        edit.undoOffers
      ).slice(0, telegramTextLimit),
      keyboard: undoKeyboardOf(config, edit.undoOffers),
    });

export const showLineSelection =
  (config: TelegramConfig) => (edit: LineSelectionEdit) =>
    Effect.tryPromise((signal) =>
      (config.fetch ?? fetch)(
        new Request(
          telegramRequest(config, "editMessageReplyMarkup", {
            chat_id: Number(edit.conversationId),
            message_id: Number(edit.channelMessageId),
            reply_markup: { inline_keyboard: lineSelectionKeyboardOf(edit) },
          }),
          { signal }
        )
      )
    ).pipe(
      Effect.matchEffect({
        onFailure: () =>
          Effect.succeed(failed("Telegram could not be reached")),
        onSuccess: (response) =>
          editDeliveryFrom(response, edit.channelMessageId),
      })
    );

export const answerPress =
  (config: TelegramConfig) => (answer: ApprovalPressAnswer) =>
    Effect.tryPromise((signal) =>
      (config.fetch ?? fetch)(
        new Request(
          telegramRequest(config, "answerCallbackQuery", {
            callback_query_id: answer.pressId,
            ...(answer.notice === undefined ? {} : { text: answer.notice }),
          }),
          { signal }
        )
      )
    ).pipe(Effect.ignore);

const SendDocumentResponseSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    result: Schema.Struct({ message_id: Schema.Int }),
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    description: Schema.optionalKey(Schema.String),
  }),
]);

interface SentFile {
  readonly conversationId: string;
  readonly filename: string;
  readonly content: Blob;
}

const documentRequest = (
  config: TelegramConfig,
  { conversationId, filename, content }: SentFile
) => {
  const form = new FormData();
  form.set("chat_id", conversationId);
  form.set("document", content, filename);
  return new Request(`${config.apiUrl}/bot${config.botToken}/sendDocument`, {
    method: "POST",
    body: form,
  });
};

const perhapsInChat = (reason: string): Delivery => ({
  ...failed(reason),
  mayBeInChat: true,
});

const documentDeliveryFrom = (response: Response) =>
  Effect.tryPromise(() => response.json()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(SendDocumentResponseSchema)),
    Effect.map((answer): Delivery =>
      answer.ok
        ? {
            _tag: "Confirmed",
            channelMessageId: String(answer.result.message_id),
          }
        : failed(
            `Telegram refused the file (${response.status}): ${answer.description ?? "no description"}`
          )
    ),
    Effect.orElseSucceed(() =>
      perhapsInChat(`Telegram answered ${response.status} without a result`)
    )
  );

const sentAsDocument = (config: TelegramConfig, file: SentFile) =>
  Effect.tryPromise((signal) =>
    (config.fetch ?? fetch)(
      new Request(documentRequest(config, file), { signal })
    )
  ).pipe(
    Effect.matchEffect({
      onFailure: () =>
        Effect.succeed(perhapsInChat("Telegram could not be reached")),
      onSuccess: documentDeliveryFrom,
    })
  );

export const sendDocument =
  (config: TelegramConfig) =>
  ({ conversationId, filename, text }: OutgoingDocument) =>
    sentAsDocument(config, {
      conversationId,
      filename,
      content: new Blob([text], { type: "text/plain" }),
    });

export const sendFile =
  (config: TelegramConfig) =>
  ({ conversationId, filename, mediaType, bytes }: OutgoingFile) =>
    sentAsDocument(config, {
      conversationId,
      filename,
      content: new Blob([new Uint8Array(bytes)], { type: mediaType }),
    });
