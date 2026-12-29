import { Effect, Option, Schema } from "effect";

import { signatureWithBotToken } from "./hmac.ts";
import { isFreshLogin, sameText } from "./telegram-login.ts";
import type { TelegramLogin } from "./telegram-login.ts";

const keyWord = "WebAppData";

const dataCheckStringOf = (fields: Readonly<Record<string, string>>) =>
  Object.keys(fields)
    .filter((name) => name !== "hash")
    .toSorted()
    .map((name) => `${name}=${fields[name]}`)
    .join("\n");

const MiniAppFieldsSchema = Schema.Struct({
  user: Schema.fromJsonString(
    Schema.Struct({
      id: Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0))),
    })
  ),
  auth_date: Schema.NumberFromString.pipe(Schema.check(Schema.isInt())),
  hash: Schema.String,
});

const decodeFields = Schema.decodeUnknownOption(MiniAppFieldsSchema);

const refused = (
  reason: Extract<TelegramLogin, { readonly _tag: "Refused" }>["reason"]
): TelegramLogin => ({ _tag: "Refused", reason });

export const verifyMiniAppLogin = Effect.fnUntraced(
  function* verifyMiniAppLogin(loginData: string, botToken: string) {
    const params = new URLSearchParams(loginData);
    const names = [...params.keys()];
    const given = Object.fromEntries(params);
    const fields = decodeFields(given);
    if (Option.isNone(fields) || new Set(names).size !== names.length) {
      return refused("malformed");
    }
    const { user, auth_date: authDate, hash } = fields.value;
    const expected = yield* Effect.promise(() =>
      signatureWithBotToken(keyWord, botToken, dataCheckStringOf(given))
    );
    if (!sameText(hash.toLowerCase(), expected)) {
      return refused("bad_signature");
    }
    return (yield* isFreshLogin(authDate))
      ? ({
          _tag: "Verified",
          telegramUserId: user.id,
        } satisfies TelegramLogin)
      : refused("stale_login");
  }
);
