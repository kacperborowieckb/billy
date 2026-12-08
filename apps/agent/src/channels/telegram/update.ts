import { Option, Schema } from "effect";

import type {
  ApprovalAnswered,
  OwnerMessage,
  UndoPressed,
} from "../../event.ts";
import type { FileKind } from "../../file/file.ts";
import {
  approvalPressDataOf,
  detailsPressDataOf,
  lineSelectionPressDataOf,
} from "./approval-press-data.ts";
import { undoPressDataOf } from "./undo-keyboard.ts";

const ForwardOriginSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("user"),
    sender_user: Schema.Struct({
      first_name: Schema.String,
      last_name: Schema.optionalKey(Schema.String),
    }),
  }),
  Schema.Struct({
    type: Schema.Literal("hidden_user"),
    sender_user_name: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("chat"),
    sender_chat: Schema.Struct({ title: Schema.optionalKey(Schema.String) }),
  }),
  Schema.Struct({
    type: Schema.Literal("channel"),
    chat: Schema.Struct({ title: Schema.optionalKey(Schema.String) }),
  }),
  Schema.Struct({ type: Schema.String }),
]);

type ForwardOrigin = typeof ForwardOriginSchema.Type;

const unknownForwardOrigin = "an unknown sender";

const maxForwardOriginLength = 100;

const singleLine = (name: string) =>
  name.replaceAll(/\s+/gu, " ").trim().slice(0, maxForwardOriginLength);

const forwardOriginName = (origin: ForwardOrigin): string => {
  if ("sender_user" in origin) {
    return [origin.sender_user.first_name, origin.sender_user.last_name]
      .filter((part) => part !== undefined && part !== "")
      .join(" ");
  }
  if ("sender_user_name" in origin) {
    return origin.sender_user_name;
  }
  if ("sender_chat" in origin) {
    return origin.sender_chat.title ?? unknownForwardOrigin;
  }
  if ("chat" in origin) {
    return origin.chat.title ?? unknownForwardOrigin;
  }
  return unknownForwardOrigin;
};

const TelegramRecordingSchema = Schema.Struct({
  file_id: Schema.String,
  duration: Schema.optionalKey(Schema.Int),
  mime_type: Schema.optionalKey(Schema.String),
  file_size: Schema.optionalKey(Schema.Int),
});

const TelegramPhotoSizeSchema = Schema.Struct({
  file_id: Schema.String,
  width: Schema.Int,
  height: Schema.Int,
  file_size: Schema.optionalKey(Schema.Int),
});

const TelegramDocumentSchema = Schema.Struct({
  file_id: Schema.String,
  mime_type: Schema.optionalKey(Schema.String),
  file_size: Schema.optionalKey(Schema.Int),
});

const TelegramUpdateSchema = Schema.Struct({
  update_id: Schema.Int,
  message: Schema.optionalKey(
    Schema.Struct({
      message_id: Schema.Int,
      date: Schema.Int,
      chat: Schema.Struct({ id: Schema.Int, type: Schema.String }),
      from: Schema.optionalKey(
        Schema.Struct({ id: Schema.Int, is_bot: Schema.Boolean })
      ),
      text: Schema.optionalKey(Schema.String),
      caption: Schema.optionalKey(Schema.String),
      voice: Schema.optionalKey(TelegramRecordingSchema),
      audio: Schema.optionalKey(TelegramRecordingSchema),
      photo: Schema.optionalKey(Schema.Array(TelegramPhotoSizeSchema)),
      document: Schema.optionalKey(TelegramDocumentSchema),
      forward_origin: Schema.optionalKey(ForwardOriginSchema),
      reply_to_message: Schema.optionalKey(
        Schema.Struct({ message_id: Schema.Int })
      ),
    })
  ),
  callback_query: Schema.optionalKey(
    Schema.Struct({
      id: Schema.String,
      from: Schema.Struct({ id: Schema.Int, is_bot: Schema.Boolean }),
      message: Schema.optionalKey(
        Schema.Struct({
          message_id: Schema.Int,
          chat: Schema.Struct({ id: Schema.Int, type: Schema.String }),
        })
      ),
      data: Schema.optionalKey(Schema.String),
    })
  ),
});

export interface TelegramTextMessage {
  readonly senderId: number;
  readonly message: OwnerMessage;
}

const millisecondsPerSecond = 1000;

type TelegramUpdate = typeof TelegramUpdateSchema.Type;

type TelegramMessage = NonNullable<TelegramUpdate["message"]>;

const ownerMessageOf = (
  updateId: number,
  message: TelegramMessage,
  text: string
): OwnerMessage => ({
  _tag: "OwnerMessage",
  channel: "telegram",
  channelUpdateId: String(updateId),
  conversationId: String(message.chat.id),
  channelMessageId: String(message.message_id),
  ...(message.reply_to_message === undefined
    ? {}
    : {
        repliedToChannelMessageId: String(message.reply_to_message.message_id),
      }),
  text,
  sentAt: new Date(message.date * millisecondsPerSecond).toISOString(),
  ...(message.forward_origin === undefined
    ? {}
    : {
        forwardOrigin:
          singleLine(forwardOriginName(message.forward_origin)) ||
          unknownForwardOrigin,
      }),
});

const privateMessageFrom = (body: unknown) =>
  Schema.decodeUnknownOption(TelegramUpdateSchema)(body).pipe(
    Option.flatMap(({ update_id: updateId, message }) =>
      message?.from === undefined ||
      message.from.is_bot ||
      message.chat.type !== "private"
        ? Option.none()
        : Option.some({ updateId, message, senderId: message.from.id })
    )
  );

export const textMessageFrom = (
  body: unknown
): Option.Option<TelegramTextMessage> =>
  privateMessageFrom(body).pipe(
    Option.flatMap(({ updateId, message, senderId }) =>
      message.text === undefined
        ? Option.none()
        : Option.some({
            senderId,
            message: ownerMessageOf(updateId, message, message.text),
          })
    )
  );

export interface DownloadableAttachment {
  readonly _tag: "Downloadable";
  readonly kind: FileKind;
  readonly telegramFileId: string;
  readonly byteSize: number | undefined;
  readonly mediaType: string;
  readonly name: string;
  readonly durationSeconds: number | undefined;
  readonly ownerRecorded: boolean;
}

export type TelegramAttachment =
  | DownloadableAttachment
  | { readonly _tag: "Unsupported" };

export interface TelegramFileMessage extends TelegramTextMessage {
  readonly attachment: TelegramAttachment;
}

const minuteOf = (sentAt: string) => sentAt.slice(0, 16).replace("T", " ");

const nameOf = (label: string, sentAt: string) =>
  `${label} ${minuteOf(sentAt)} UTC`;

const recordingAttachmentOf = (
  { voice, audio }: TelegramMessage,
  sentAt: string
): DownloadableAttachment | undefined => {
  const recording = voice ?? audio;
  if (recording === undefined) {
    return;
  }
  const ownerRecorded = voice !== undefined;
  return {
    _tag: "Downloadable",
    kind: "voice",
    telegramFileId: recording.file_id,
    byteSize: recording.file_size,
    mediaType:
      recording.mime_type ?? (ownerRecorded ? "audio/ogg" : "audio/mpeg"),
    name: nameOf(ownerRecorded ? "Voice message" : "Audio file", sentAt),
    durationSeconds: recording.duration,
    ownerRecorded,
  };
};

const photoAttachmentOf = (
  { photo = [] }: TelegramMessage,
  sentAt: string
): DownloadableAttachment | undefined => {
  const [largest] = photo.toSorted(
    (left, right) => right.width * right.height - left.width * left.height
  );
  return largest === undefined
    ? undefined
    : {
        _tag: "Downloadable",
        kind: "photo",
        telegramFileId: largest.file_id,
        byteSize: largest.file_size,
        mediaType: "image/jpeg",
        name: nameOf("Photo", sentAt),
        durationSeconds: undefined,
        ownerRecorded: false,
      };
};

const pdfMediaType = "application/pdf";

const documentAttachmentOf = (
  { document }: TelegramMessage,
  sentAt: string
): TelegramAttachment | undefined => {
  if (document === undefined) {
    return;
  }
  return document.mime_type === pdfMediaType
    ? {
        _tag: "Downloadable",
        kind: "pdf",
        telegramFileId: document.file_id,
        byteSize: document.file_size,
        mediaType: pdfMediaType,
        name: nameOf("PDF", sentAt),
        durationSeconds: undefined,
        ownerRecorded: false,
      }
    : { _tag: "Unsupported" };
};

const attachmentOf = (
  message: TelegramMessage,
  sentAt: string
): TelegramAttachment | undefined =>
  recordingAttachmentOf(message, sentAt) ??
  photoAttachmentOf(message, sentAt) ??
  documentAttachmentOf(message, sentAt);

export const fileMessageFrom = (
  body: unknown
): Option.Option<TelegramFileMessage> =>
  privateMessageFrom(body).pipe(
    Option.flatMap(({ updateId, message, senderId }) => {
      const owned = ownerMessageOf(updateId, message, message.caption ?? "");
      const attachment = attachmentOf(message, owned.sentAt);
      return attachment === undefined
        ? Option.none()
        : Option.some({ senderId, message: owned, attachment });
    })
  );

export interface TelegramApprovalPress {
  readonly senderId: number;
  readonly answered: ApprovalAnswered;
}

export const approvalPressFrom = (
  body: unknown
): Option.Option<TelegramApprovalPress> =>
  Schema.decodeUnknownOption(TelegramUpdateSchema)(body).pipe(
    Option.flatMap(({ callback_query: press }) => {
      const data =
        press?.data === undefined ? undefined : approvalPressDataOf(press.data);
      if (
        press?.message === undefined ||
        data === undefined ||
        press.from.is_bot ||
        press.message.chat.type !== "private"
      ) {
        return Option.none();
      }
      return Option.some({
        senderId: press.from.id,
        answered: {
          _tag: "ApprovalAnswered",
          channel: "telegram",
          pressId: press.id,
          conversationId: String(press.message.chat.id),
          channelMessageId: String(press.message.message_id),
          pendingApprovalId: data.pendingApprovalId,
          answer: data.answer,
          ...(data.choice === undefined ? {} : { choice: data.choice }),
          ...(data.lineSelection === undefined
            ? {}
            : { lineSelection: data.lineSelection }),
        },
      });
    })
  );

export interface TelegramDetailsPress {
  readonly senderId: number;
  readonly pressId: string;
  readonly conversationId: string;
  readonly pendingApprovalId: string;
}

export const detailsPressFrom = (
  body: unknown
): Option.Option<TelegramDetailsPress> =>
  Schema.decodeUnknownOption(TelegramUpdateSchema)(body).pipe(
    Option.flatMap(({ callback_query: press }) => {
      const pendingApprovalId =
        press?.data === undefined ? undefined : detailsPressDataOf(press.data);
      if (
        press?.message === undefined ||
        pendingApprovalId === undefined ||
        press.from.is_bot ||
        press.message.chat.type !== "private"
      ) {
        return Option.none();
      }
      return Option.some({
        senderId: press.from.id,
        pressId: press.id,
        conversationId: String(press.message.chat.id),
        pendingApprovalId,
      });
    })
  );

export interface TelegramUndoPress {
  readonly senderId: number;
  readonly pressed: UndoPressed;
}

export const undoPressFrom = (
  body: unknown
): Option.Option<TelegramUndoPress> =>
  Schema.decodeUnknownOption(TelegramUpdateSchema)(body).pipe(
    Option.flatMap(({ callback_query: press }) => {
      const receiptItemId =
        press?.data === undefined ? undefined : undoPressDataOf(press.data);
      if (
        press?.message === undefined ||
        receiptItemId === undefined ||
        press.from.is_bot ||
        press.message.chat.type !== "private"
      ) {
        return Option.none();
      }
      return Option.some({
        senderId: press.from.id,
        pressed: {
          _tag: "UndoPressed",
          channel: "telegram",
          pressId: press.id,
          conversationId: String(press.message.chat.id),
          channelMessageId: String(press.message.message_id),
          receiptItemId,
        },
      });
    })
  );

export interface TelegramLineSelectionPress extends TelegramDetailsPress {
  readonly channelMessageId: string;
  readonly lineSelection?: number;
}

export const lineSelectionPressFrom = (
  body: unknown
): Option.Option<TelegramLineSelectionPress> =>
  Schema.decodeUnknownOption(TelegramUpdateSchema)(body).pipe(
    Option.flatMap(({ callback_query: press }) => {
      const data =
        press?.data === undefined
          ? undefined
          : lineSelectionPressDataOf(press.data);
      if (
        press?.message === undefined ||
        data === undefined ||
        press.from.is_bot ||
        press.message.chat.type !== "private"
      ) {
        return Option.none();
      }
      return Option.some({
        senderId: press.from.id,
        pressId: press.id,
        conversationId: String(press.message.chat.id),
        channelMessageId: String(press.message.message_id),
        ...data,
      });
    })
  );
