import { Effect } from "effect";

import type { FakeTelegramMessage } from "../local-fakes.ts";
import { sendTelegramUpdate } from "../telegram-update.ts";
import type { TelegramTextUpdate } from "../telegram-update.ts";
import { EvalWorkerFailed } from "./eval-worker-failed.ts";

export interface FakeTelegramApi {
  readonly telegramApiUrl: string;
  readonly sentTelegramMessages: () => readonly FakeTelegramMessage[];
  readonly keepTelegramFile: (fileId: string, bytes: Buffer) => void;
}

export const textOf = (parts: readonly FakeTelegramMessage[]) =>
  parts.length === 0 ? null : parts.map((part) => part.text).join("\n");

export const sentTextTo = (
  userId: number,
  sentSinceInput: readonly FakeTelegramMessage[]
) => textOf(sentSinceInput.filter((message) => message.chatId === userId));

export const acceptedByWebhook = <Failure extends { readonly message: string }>(
  webhook: Effect.Effect<
    { readonly status: number; readonly text: string },
    Failure
  >
) =>
  webhook.pipe(
    Effect.mapError(
      ({ message }) =>
        new EvalWorkerFailed({ route: "/telegram/webhook", detail: message })
    ),
    Effect.filterOrFail(
      ({ status }) => status === 200,
      ({ status, text }) =>
        new EvalWorkerFailed({
          route: "/telegram/webhook",
          detail: `${status} ${text}`,
        })
    )
  );

export const telegramUpdateSender =
  ({
    workerUrl,
    webhookSecret,
  }: {
    readonly workerUrl: URL;
    readonly webhookSecret: string;
  }) =>
  (update: TelegramTextUpdate) =>
    acceptedByWebhook(sendTelegramUpdate({ workerUrl, webhookSecret, update }));
