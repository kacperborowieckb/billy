import { Clock, Effect } from "effect";

import { sampleTelegramUserId } from "./after-press.ts";
import { fileFieldsOf } from "./attached-file.ts";
import { checkBurstSend } from "./burst-split.ts";
import { shownOwnerText } from "./long-chat.ts";
import type { NumberedMessage } from "./message-groups.ts";
import { sendTelegramUpdate } from "./telegram-update.ts";

export const sendMessages = Effect.fnUntraced(function* sendMessages(
  {
    workerUrl,
    webhookSecret,
    keepTelegramFile,
  }: {
    readonly workerUrl: URL;
    readonly webhookSecret: string;
    readonly keepTelegramFile: (fileId: string, bytes: Buffer) => void;
  },
  messages: readonly NumberedMessage[]
) {
  const lines: string[] = [];
  const startedAt = yield* Clock.currentTimeMillis;
  for (const sent of messages) {
    const webhook = yield* sendTelegramUpdate({
      workerUrl,
      webhookSecret,
      update: {
        updateId: sent.updateId,
        messageId: sent.messageId,
        userId: sampleTelegramUserId,
        text: sent.text,
        fileFields: yield* fileFieldsOf(sent, keepTelegramFile),
        forwardedFrom: sent.forwardedFrom,
        repliesToMessageId: sent.repliesToMessageId,
      },
    });
    lines.push(
      `Webhook answered ${webhook.status} for the message "${shownOwnerText(sent.text)}"${
        sent.repliesToMessageId === undefined
          ? ""
          : `, a reply to message ${sent.repliesToMessageId}`
      }`
    );
  }
  yield* checkBurstSend({
    messageCount: messages.length,
    sendMillis: (yield* Clock.currentTimeMillis) - startedAt,
  });
  return lines;
});
