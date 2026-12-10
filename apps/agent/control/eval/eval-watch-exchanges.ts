import { Effect, Schedule } from "effect";

import type { Exchange } from "../../eval/eval-contract.ts";
import { textPdf } from "../../eval/text-pdf.ts";
import type { FakeTelegramMessage } from "../local-fakes.ts";
import { pressTelegramButton } from "../telegram-update.ts";
import type { PdfArrivesEvent } from "./eval-case.ts";
import { acceptedByWebhook, sentTextTo } from "./eval-telegram.ts";
import type { FakeTelegramApi, telegramUpdateSender } from "./eval-telegram.ts";
import type { evalWorkerClient } from "./eval-worker-client.ts";
import { TurnUnfinished } from "./turn-unfinished.ts";

const allowingPressData = /^(?:approve|choose0):/u;

const sentPollInterval = "50 millis";

const tapText = "No Owner message. The Owner tapped the newest card.";

const noCardText = "No Owner message. There was no card to tap.";

const pdfArrivesText = (name: string) =>
  `The Owner sent the PDF file ${name} with no text.`;

const allowingButtonOf = ({ buttons = [] }: FakeTelegramMessage) =>
  buttons.find(({ callback_data: data }) => allowingPressData.test(data ?? ""));

export const evalWatchExchanges = ({
  workerUrl,
  webhookSecret,
  telegram,
  client,
  sendUpdate,
  takeMessageId,
  timeoutMillis,
}: {
  readonly workerUrl: URL;
  readonly webhookSecret: string;
  readonly telegram: FakeTelegramApi;
  readonly client: ReturnType<typeof evalWorkerClient>;
  readonly sendUpdate: ReturnType<typeof telegramUpdateSender>;
  readonly takeMessageId: () => number;
  readonly timeoutMillis: number;
}) => {
  const sentSince = (userId: number, before: number) =>
    sentTextTo(userId, telegram.sentTelegramMessages().slice(before));

  const answeredAfter = (sentBefore: number) =>
    Effect.sync(() => telegram.sentTelegramMessages().length).pipe(
      Effect.repeat({
        schedule: Schedule.spaced(sentPollInterval),
        until: (sent) => sent > sentBefore,
      }),
      Effect.timeoutOrElse({
        duration: timeoutMillis,
        orElse: () =>
          Effect.fail(
            new TurnUnfinished({
              ownerText: tapText,
              timeoutMillis,
              usage: [],
            })
          ),
      })
    );

  const pdfArrives = Effect.fnUntraced(function* pdfArrives(
    ownerId: string,
    userId: number,
    { pdf }: PdfArrivesEvent
  ) {
    const messageId = takeMessageId();
    const ownerText = pdfArrivesText(pdf.name);
    const fileId = `eval-file-${messageId}`;
    const bytes = Buffer.from(textPdf(pdf.pages));
    telegram.keepTelegramFile(fileId, bytes);
    const sentBeforeInput = telegram.sentTelegramMessages().length;
    yield* sendUpdate({
      updateId: messageId,
      messageId,
      userId,
      text: ownerText,
      fileFields: {
        document: {
          file_id: fileId,
          file_name: pdf.name,
          mime_type: "application/pdf",
          file_size: bytes.byteLength,
        },
      },
    });
    yield* client.watchesSettled(ownerId, ownerText);
    return {
      ownerText,
      agentReply: sentSince(userId, sentBeforeInput),
    } satisfies Exchange;
  });

  const tap = Effect.fnUntraced(function* tap(ownerId: string, userId: number) {
    const card = telegram
      .sentTelegramMessages()
      .findLast(
        (message) =>
          message.chatId === userId && allowingButtonOf(message) !== undefined
      );
    if (card === undefined) {
      return { ownerText: noCardText, agentReply: null } satisfies Exchange;
    }
    const sentBeforeTap = telegram.sentTelegramMessages().length;
    yield* acceptedByWebhook(
      pressTelegramButton({
        workerUrl,
        webhookSecret,
        press: {
          updateId: takeMessageId(),
          userId,
          messageId: card.messageId ?? 0,
          data: allowingButtonOf(card)?.callback_data ?? "",
        },
      })
    );
    yield* answeredAfter(sentBeforeTap);
    yield* client.watchesSettled(ownerId, tapText);
    return {
      ownerText: tapText,
      agentReply: sentSince(userId, sentBeforeTap),
    } satisfies Exchange;
  });

  return { pdfArrives, tap };
};
