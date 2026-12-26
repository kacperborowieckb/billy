import { Effect, Redacted, Schema } from "effect";

import { fetchText } from "../cloudflare/cloudflare-request.ts";
import { ValueNotAccepted } from "./value-not-accepted.ts";

const BotSchema = Schema.Struct({
  result: Schema.Struct({ username: Schema.String }),
});

const WebhookSchema = Schema.Struct({
  result: Schema.Struct({ url: Schema.String }),
});

const botTokenPattern = /^\d+:[\w-]+$/u;

const wrongToken = () =>
  new ValueNotAccepted({
    message:
      "Telegram does not know this token. Copy the whole token from the message of https://t.me/BotFather, for example 123456:ABC-DEF, and paste it.",
  });

const noAnswer = () =>
  new ValueNotAccepted({
    message:
      "Telegram did not answer. Check the network and paste the token again.",
  });

const refusedStatuses: ReadonlySet<number> = new Set([401, 404]);

const askTelegram = <A>(
  botUrl: string,
  method: string,
  schema: Schema.Codec<A, unknown>
) =>
  fetchText(new URL(`${botUrl}/${method}`), {}).pipe(
    Effect.mapError(noAnswer),
    Effect.flatMap(({ status, text }) =>
      refusedStatuses.has(status)
        ? Effect.fail(wrongToken())
        : Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(text).pipe(
            Effect.mapError(noAnswer)
          )
    )
  );

export const checkTelegramBot = Effect.fnUntraced(function* checkTelegramBot(
  telegramApiUrl: string,
  token: Redacted.Redacted
) {
  if (!botTokenPattern.test(Redacted.value(token))) {
    return yield* wrongToken();
  }
  const botUrl = `${telegramApiUrl}/bot${Redacted.value(token)}`;
  const bot = yield* askTelegram(botUrl, "getMe", BotSchema);
  const webhook = yield* askTelegram(botUrl, "getWebhookInfo", WebhookSchema);
  return { username: bot.result.username, webhookUrl: webhook.result.url };
});
