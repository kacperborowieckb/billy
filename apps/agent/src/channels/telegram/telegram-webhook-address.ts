import { Data, Duration, Effect, Schema } from "effect";

import type { TelegramConfig } from "./telegram-send.ts";

const WebhookInfoSchema = Schema.Struct({
  ok: Schema.Literal(true),
  result: Schema.Struct({ url: Schema.String }),
});

const WebhookDeletedSchema = Schema.Struct({ ok: Schema.Literal(true) });

export class TelegramDidNotAnswer extends Data.TaggedError(
  "TelegramDidNotAnswer"
) {}

type TelegramBot = Pick<TelegramConfig, "apiUrl" | "botToken">;

const answerTimeLimit = Duration.seconds(15);

const askTelegram = <A>(
  { apiUrl, botToken }: TelegramBot,
  method: string,
  schema: Schema.Codec<A, unknown>
) =>
  Effect.tryPromise(async (signal) => {
    const response = await fetch(`${apiUrl}/bot${botToken}/${method}`, {
      signal,
    });
    return await response.json<unknown>();
  }).pipe(
    Effect.timeout(answerTimeLimit),
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.mapError(() => new TelegramDidNotAnswer())
  );

export const telegramWebhookAddress = (bot: TelegramBot) =>
  askTelegram(bot, "getWebhookInfo", WebhookInfoSchema).pipe(
    Effect.map(({ result }) => result.url)
  );

export const deleteTelegramWebhook = (bot: TelegramBot) =>
  askTelegram(bot, "deleteWebhook", WebhookDeletedSchema);
