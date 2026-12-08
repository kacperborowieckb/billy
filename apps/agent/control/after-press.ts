import { Effect } from "effect";

import { settledDelivery } from "./delivery.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { sendTelegramUpdate } from "./telegram-update.ts";

export const sampleTelegramUserId = 424_242;

const firstUpdateId = 2_000_000;
const firstMessageId = 2000;
const replyTimeout = "30 seconds";

export interface AfterPress {
  readonly messages: readonly string[];
  readonly workerUrl: URL;
  readonly secrets: {
    readonly TELEGRAM_WEBHOOK_SECRET: string;
    readonly OPERATOR_TOKEN: string;
  };
  readonly ownerId: string;
  readonly fakes: {
    readonly sentTelegramMessages: () => readonly FakeTelegramMessage[];
  };
  readonly fakeMcp: { readonly calls: () => readonly string[] } | undefined;
}

const sentLine = ({ text, buttons = [] }: FakeTelegramMessage) =>
  `Telegram sendMessage: "${text}"${buttons.map((button) => ` [${button.text}]`).join("")}`;

export const sendAfterPress = Effect.fnUntraced(function* sendAfterPress({
  messages,
  workerUrl,
  secrets,
  ownerId,
  fakes,
  fakeMcp,
}: AfterPress) {
  const lines: string[] = [];
  for (const [index, text] of messages.entries()) {
    const sentBefore = fakes.sentTelegramMessages().length;
    const messageId = firstMessageId + index;
    yield* sendTelegramUpdate({
      workerUrl,
      webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET,
      update: {
        updateId: firstUpdateId + index,
        messageId,
        userId: sampleTelegramUserId,
        text,
      },
    });
    yield* settledDelivery({
      workerUrl: workerUrl.origin,
      token: secrets.OPERATOR_TOKEN,
      ownerId,
      messageId,
      timeout: replyTimeout,
    });
    lines.push(
      `Message after the press: "${text}"`,
      ...fakes.sentTelegramMessages().slice(sentBefore).map(sentLine),
      `Fake MCP server tool calls: ${(fakeMcp?.calls() ?? []).join(", ")}`
    );
  }
  return lines;
});
