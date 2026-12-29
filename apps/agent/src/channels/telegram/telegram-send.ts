import { Effect, Schema } from "effect";

import type {
  ApprovalDelivery,
  ApprovalMessage,
  Delivery,
  ConfirmedPart,
  FailedDelivery,
  OutgoingApprovalMessage,
  OutgoingMessage,
  OutgoingOwnerProofLink,
} from "../channel.ts";
import { approvalBlocksOf } from "./approval-keyboard.ts";
import type { ApprovalBlock, InlineKeyboard } from "./approval-keyboard.ts";
import {
  approvalNotSentStatus,
  approvalTextLimit,
  statusLineSeparator,
  telegramParts,
} from "./telegram-text.ts";
import { undoKeyboardOf } from "./undo-keyboard.ts";

export interface TelegramConfig {
  readonly apiUrl: string;
  readonly botToken: string;
  readonly edgeUrl: string;
  readonly fetch?: typeof fetch;
}

const SendMessageResponseSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    result: Schema.Struct({ message_id: Schema.Int }),
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    description: Schema.optionalKey(Schema.String),
  }),
]);

export const failed = (
  reason: string,
  httpStatus?: number
): FailedDelivery => ({
  _tag: "Failed",
  reason,
  httpStatus,
});

const withPossibleMessage = (
  failure: FailedDelivery,
  mayBeInChat: boolean
): FailedDelivery =>
  mayBeInChat ? { ...failure, mayBeInChat: true } : failure;

export const noLinkPreview = {
  link_preview_options: { is_disabled: true },
} as const;

export interface TelegramPart extends OutgoingMessage {
  readonly keyboard?: InlineKeyboard;
  readonly withoutLinkPreview?: true;
}

const replyMarkupOf = ({ keyboard, asksAboutPageId }: TelegramPart) => {
  if (keyboard !== undefined) {
    return { reply_markup: { inline_keyboard: keyboard } };
  }
  return asksAboutPageId === undefined
    ? {}
    : { reply_markup: { force_reply: true } };
};

const sendMessageRequest = (config: TelegramConfig, message: TelegramPart) =>
  new Request(`${config.apiUrl}/bot${config.botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: Number(message.conversationId),
      text: message.text,
      ...(message.inReplyTo === undefined
        ? {}
        : {
            reply_parameters: {
              message_id: Number(message.inReplyTo),
              allow_sending_without_reply: true,
            },
          }),
      ...replyMarkupOf(message),
      ...(message.withoutLinkPreview === true ? noLinkPreview : {}),
    }),
  });

const deliveryFrom = (response: Response) =>
  Effect.tryPromise(() => response.json()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(SendMessageResponseSchema)),
    Effect.map((answer): Delivery => {
      if (answer.ok) {
        return {
          _tag: "Confirmed",
          channelMessageId: String(answer.result.message_id),
        };
      }
      return failed(
        `Telegram refused the message (${response.status}): ${answer.description ?? "no description"}`,
        response.status
      );
    }),
    Effect.orElseSucceed(() =>
      withPossibleMessage(
        failed(
          `Telegram answered ${response.status} without a result`,
          response.status
        ),
        true
      )
    )
  );

export const sendPart = (config: TelegramConfig, message: TelegramPart) =>
  Effect.tryPromise(() =>
    (config.fetch ?? fetch)(sendMessageRequest(config, message))
  ).pipe(
    Effect.matchEffect({
      onFailure: () =>
        Effect.succeed(
          withPossibleMessage(failed("Telegram could not be reached"), true)
        ),
      onSuccess: deliveryFrom,
    })
  );

const shownPrefixOf = (fullText: string, shownParts: readonly string[]) => {
  let end = 0;
  for (const part of shownParts) {
    const at = fullText.indexOf(part, end);
    end = at === -1 ? end : at + part.length;
  }
  return fullText.slice(0, end);
};

const withShownStart = (
  failure: FailedDelivery,
  fullText: string,
  confirmed: readonly ConfirmedPart[]
): FailedDelivery => {
  const last = confirmed.at(-1);
  return last === undefined
    ? failure
    : {
        ...failure,
        confirmedPart: {
          channelMessageId: last.channelMessageId,
          text: shownPrefixOf(
            fullText,
            confirmed.map(({ text }) => text)
          ),
        },
      };
};

const sendParts = Effect.fnUntraced(function* sendParts(
  config: TelegramConfig,
  fullText: string,
  parts: readonly TelegramPart[]
) {
  const [first, ...rest] = parts;
  if (first === undefined) {
    return failed("The reply has no text");
  }
  let delivery = yield* sendPart(config, first);
  let sentPart = first;
  const confirmed: ConfirmedPart[] = [];
  for (const part of rest) {
    if (delivery._tag === "Failed") {
      break;
    }
    confirmed.push({
      channelMessageId: delivery.channelMessageId,
      text: sentPart.text,
    });
    delivery = yield* sendPart(config, part);
    sentPart = part;
  }
  if (delivery._tag === "Failed" && parts.length > 1) {
    const failure = withPossibleMessage(
      failed(
        `Part ${confirmed.length + 1} of ${parts.length}: ${delivery.reason}`,
        delivery.httpStatus
      ),
      confirmed.length > 0 || delivery.mayBeInChat === true
    );
    return withShownStart(failure, fullText, confirmed);
  }
  return delivery._tag === "Confirmed" && confirmed.length > 0
    ? {
        ...delivery,
        earlierChannelMessageIds: confirmed.map(
          ({ channelMessageId }) => channelMessageId
        ),
      }
    : delivery;
});

const textPartsOf = (
  config: TelegramConfig,
  message: OutgoingMessage
): TelegramPart[] => {
  const texts = telegramParts(message.text);
  return texts.map((text, index) => ({
    ...message,
    text,
    ...(message.undoOffers !== undefined && index === texts.length - 1
      ? { keyboard: undoKeyboardOf(config, message.undoOffers) }
      : {}),
  }));
};

const undoMessagesOf = (
  { undoOffers }: Pick<OutgoingMessage, "undoOffers">,
  channelMessageId: string
) =>
  undoOffers === undefined
    ? {}
    : {
        undoMessages: [{ channel: "telegram" as const, channelMessageId }],
      };

export const send = (config: TelegramConfig) => (message: OutgoingMessage) =>
  sendParts(config, message.text, textPartsOf(config, message)).pipe(
    Effect.map((delivery): Delivery =>
      delivery._tag === "Confirmed"
        ? { ...delivery, ...undoMessagesOf(message, delivery.channelMessageId) }
        : delivery
    )
  );

export const sendOwnerProofLink =
  (config: TelegramConfig) => (link: OutgoingOwnerProofLink) =>
    config.edgeUrl === ""
      ? Effect.succeed(failed("The Edge public URL is not configured"))
      : sendPart(config, {
          conversationId: link.conversationId,
          text: link.text,
          keyboard: [
            [
              {
                text: link.label,
                login_url: { url: `${config.edgeUrl}${link.edgePath}` },
              },
            ],
          ],
        });

interface SentApprovalMessage {
  readonly conversationId: string;
  readonly channelMessageId: string;
  readonly text: string;
}

const editMessageTextRequest = (
  config: TelegramConfig,
  message: SentApprovalMessage
) =>
  new Request(`${config.apiUrl}/bot${config.botToken}/editMessageText`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: Number(message.conversationId),
      message_id: Number(message.channelMessageId),
      text: `${message.text}${statusLineSeparator}${approvalNotSentStatus}`,
      ...noLinkPreview,
    }),
  });

const cancelApprovalMessage = (
  config: TelegramConfig,
  message: SentApprovalMessage
) =>
  Effect.tryPromise(() =>
    (config.fetch ?? fetch)(editMessageTextRequest(config, message))
  ).pipe(Effect.ignore);

const sendCardParts = Effect.fnUntraced(function* sendCardParts(
  config: TelegramConfig,
  { conversationId }: OutgoingApprovalMessage,
  { earlierTexts }: ApprovalBlock
) {
  const sentIds: string[] = [];
  for (const text of earlierTexts ?? []) {
    const sent = yield* sendPart(config, {
      conversationId,
      text,
      withoutLinkPreview: true,
    });
    if (sent._tag === "Failed") {
      return { sentIds, failure: sent };
    }
    sentIds.push(sent.channelMessageId);
  }
  return { sentIds, failure: undefined };
});

export const sendWithApprovals = (config: TelegramConfig) =>
  Effect.fnUntraced(function* sendWithApprovalsEffect(
    message: OutgoingApprovalMessage
  ) {
    const textParts = textPartsOf(config, message);
    const sentTextMessageIds: string[] = [];
    let undoMessages = {};
    if (textParts.length > 0) {
      const sentText = yield* sendParts(config, message.text, textParts);
      if (sentText._tag === "Failed") {
        return sentText;
      }
      sentTextMessageIds.push(
        ...(sentText.earlierChannelMessageIds ?? []),
        sentText.channelMessageId
      );
      undoMessages = undoMessagesOf(message, sentText.channelMessageId);
    }
    const blocks = approvalBlocksOf(message.approvals, approvalTextLimit);
    const approvalMessages: ApprovalMessage[] = [];
    const sentMessages: SentApprovalMessage[] = [];
    let channelMessageId = "";
    const cardPartIds: string[] = [];
    for (const [index, block] of blocks.entries()) {
      const earlierParts = yield* sendCardParts(config, message, block);
      cardPartIds.push(...earlierParts.sentIds);
      const sent =
        earlierParts.failure ??
        (yield* sendPart(config, {
          conversationId: message.conversationId,
          ...(message.inReplyTo === undefined
            ? {}
            : { inReplyTo: message.inReplyTo }),
          text: block.text,
          keyboard: block.keyboard,
          withoutLinkPreview: true,
        }));
      if (sent._tag === "Failed") {
        yield* Effect.forEach(
          sentMessages,
          (sentMessage) => cancelApprovalMessage(config, sentMessage),
          { discard: true }
        );
        const failure = withPossibleMessage(
          failed(
            `Approval message ${index + 1} of ${blocks.length}: ${sent.reason}`,
            sent.httpStatus
          ),
          textParts.length > 0 ||
            sentMessages.length > 0 ||
            cardPartIds.length > 0 ||
            sent.mayBeInChat === true
        );
        const lastTextId = sentTextMessageIds.at(-1);
        return lastTextId === undefined
          ? failure
          : {
              ...failure,
              confirmedPart: {
                channelMessageId: lastTextId,
                text: message.text,
              },
            };
      }
      ({ channelMessageId } = sent);
      sentMessages.push({
        conversationId: message.conversationId,
        channelMessageId,
        text: block.text,
      });
      approvalMessages.push(
        ...block.pendingApprovalIds.map((pendingApprovalId) => ({
          pendingApprovalId,
          channelMessageId: sent.channelMessageId,
        }))
      );
    }
    const earlierChannelMessageIds = [
      ...sentTextMessageIds,
      ...cardPartIds,
      ...sentMessages.slice(0, -1).map((sent) => sent.channelMessageId),
    ];
    return {
      _tag: "Confirmed",
      channelMessageId,
      ...(earlierChannelMessageIds.length === 0
        ? {}
        : { earlierChannelMessageIds }),
      approvalMessages,
      ...undoMessages,
    } satisfies ApprovalDelivery;
  });
