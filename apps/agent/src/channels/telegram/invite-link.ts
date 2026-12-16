import { Data, Effect, Schema } from "effect";

const startPayloadPattern = /^\/start (?<code>[A-Za-z0-9_-]{1,64})$/u;

const joinPattern = /^join:(?<code>[A-Za-z0-9_-]{1,59})$/u;

export const inviteCodeOfStart = (text: string) =>
  startPayloadPattern.exec(text)?.groups?.["code"];

export const inviteCodeOfJoinPress = (data: string) =>
  joinPattern.exec(data)?.groups?.["code"];

export const joinCallbackData = (code: string) => `join:${code}`;

export const inviteLinkOf = (botUsername: string, code: string) =>
  `https://t.me/${botUsername}?start=${code}`;

const BotSchema = Schema.Struct({
  ok: Schema.Literal(true),
  result: Schema.Struct({ username: Schema.String }),
});

export class TelegramBotUnknown extends Data.TaggedError("TelegramBotUnknown")<{
  readonly cause: unknown;
}> {}

export const telegramBotUsername = ({
  apiUrl,
  botToken,
}: {
  readonly apiUrl: string;
  readonly botToken: string;
}) =>
  Effect.tryPromise(async () => {
    const response = await fetch(`${apiUrl}/bot${botToken}/getMe`);
    return await response.json<unknown>();
  }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(BotSchema)),
    Effect.map(({ result }) => result.username),
    Effect.mapError((cause) => new TelegramBotUnknown({ cause }))
  );
