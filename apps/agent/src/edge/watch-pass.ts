import { Clock, Effect, Option, Schema } from "effect";

import { signatureWithBotToken } from "./hmac.ts";
import { isFreshLogin, sameText } from "./telegram-login.ts";

const keyWord = "LiveViewPass";

const passPattern =
  /^(?<telegramUserId>\d{1,16})\.(?<jobId>[\da-f-]{36})\.(?<issuedAt>\d{1,12})\.(?<signature>[\da-f]{64})$/u;

const PassFieldsSchema = Schema.Struct({
  telegramUserId: Schema.NumberFromString.pipe(Schema.check(Schema.isInt())),
  jobId: Schema.String,
  issuedAt: Schema.NumberFromString.pipe(Schema.check(Schema.isInt())),
  signature: Schema.String,
});

const decodePassFields = Schema.decodeUnknownOption(PassFieldsSchema);

export interface Watcher {
  readonly telegramUserId: number;
  readonly jobId: string;
}

const claimOf = ({ telegramUserId, jobId }: Watcher, issuedAt: number) =>
  `${telegramUserId}.${jobId}.${issuedAt}`;

export const newWatchPass = Effect.fnUntraced(function* newWatchPass(
  watcher: Watcher,
  botToken: string
) {
  const issuedAt = Math.floor((yield* Clock.currentTimeMillis) / 1000);
  const claim = claimOf(watcher, issuedAt);
  const signature = yield* Effect.promise(() =>
    signatureWithBotToken(keyWord, botToken, claim)
  );
  return `${claim}.${signature}`;
});

export const watcherOfPass = Effect.fnUntraced(function* watcherOfPass(
  pass: string,
  botToken: string
) {
  const fields = decodePassFields(passPattern.exec(pass)?.groups);
  if (Option.isNone(fields)) {
    return Option.none<Watcher>();
  }
  const { telegramUserId, jobId, issuedAt, signature } = fields.value;
  const watcher = { telegramUserId, jobId };
  const expected = yield* Effect.promise(() =>
    signatureWithBotToken(keyWord, botToken, claimOf(watcher, issuedAt))
  );
  return sameText(signature, expected) && (yield* isFreshLogin(issuedAt))
    ? Option.some<Watcher>(watcher)
    : Option.none<Watcher>();
});
