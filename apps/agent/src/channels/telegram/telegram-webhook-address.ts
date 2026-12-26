import { Data, Effect, Schema } from "effect";

const WebhookInfoSchema = Schema.Struct({
  ok: Schema.Literal(true),
  result: Schema.Struct({ url: Schema.String }),
});

const WebhookDeletedSchema = Schema.Struct({ ok: Schema.Literal(true) });

export class TelegramDidNotAnswer extends Data.TaggedError(
  "TelegramDidNotAnswer"
) {}

interface TelegramBot {
  readonly apiUrl: string;
  readonly botToken: string;
}

const askTelegram = <A>(
  { apiUrl, botToken }: TelegramBot,
  method: string,
  schema: Schema.Codec<A, unknown>
) =>
  Effect.tryPromise(async () => {
    const response = await fetch(`${apiUrl}/bot${botToken}/${method}`);
    return await response.json<unknown>();
  }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.mapError(() => new TelegramDidNotAnswer())
  );

export const telegramWebhookAddress = (bot: TelegramBot) =>
  askTelegram(bot, "getWebhookInfo", WebhookInfoSchema).pipe(
    Effect.map(({ result }) => result.url)
  );

export const deleteTelegramWebhook = (bot: TelegramBot) =>
  askTelegram(bot, "deleteWebhook", WebhookDeletedSchema);
