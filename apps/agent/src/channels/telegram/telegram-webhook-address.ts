import { Data, Duration, Effect, Schema } from "effect";

import type { TelegramConfig } from "./telegram-send.ts";

const WebhookInfoSchema = Schema.Struct({
  ok: Schema.Literal(true),
  result: Schema.Struct({ url: Schema.String }),
});

const WebhookChangedSchema = Schema.Struct({ ok: Schema.Literal(true) });

const updatesOfBilly = ["message", "callback_query"] as const;

export class TelegramDidNotAnswer extends Data.TaggedError(
  "TelegramDidNotAnswer"
) {}

type TelegramBot = Pick<TelegramConfig, "apiUrl" | "botToken">;

const answerTimeLimit = Duration.seconds(15);

const askTelegram = <A>(
  { apiUrl, botToken }: TelegramBot,
  { method, body }: { readonly method: string; readonly body?: unknown },
  schema: Schema.Codec<A, unknown>
) =>
  Effect.tryPromise(async (signal) => {
    const response = await fetch(`${apiUrl}/bot${botToken}/${method}`, {
      signal,
      ...(body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
    });
    return await response.json<unknown>();
  }).pipe(
    Effect.timeout(answerTimeLimit),
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.mapError(() => new TelegramDidNotAnswer())
  );

export const telegramWebhookAddress = (bot: TelegramBot) =>
  askTelegram(bot, { method: "getWebhookInfo" }, WebhookInfoSchema).pipe(
    Effect.map(({ result }) => result.url)
  );

export const deleteTelegramWebhook = (bot: TelegramBot) =>
  askTelegram(bot, { method: "deleteWebhook" }, WebhookChangedSchema);

export const setTelegramWebhook = (
  bot: TelegramBot,
  { url, secret }: { readonly url: string; readonly secret: string }
) =>
  askTelegram(
    bot,
    {
      method: "setWebhook",
      body: { url, secret_token: secret, allowed_updates: updatesOfBilly },
    },
    WebhookChangedSchema
  );
