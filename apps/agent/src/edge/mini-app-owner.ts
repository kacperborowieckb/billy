import { Effect, Option } from "effect";

import { telegramIdentity } from "../channels/telegram/telegram-identity.ts";
import { Directory } from "../directory/directory.ts";
import type { OwnerId } from "../owner-id.ts";
import { verifyMiniAppLogin } from "./mini-app-login.ts";

const miniAppScheme = "tma ";

export interface TelegramOwner {
  readonly ownerId: OwnerId;
  readonly telegramUserId: number;
}

export const presentedProofOf = (request: Request, scheme: string) => {
  const proof = request.headers.get("Authorization") ?? "";
  return proof.startsWith(scheme)
    ? Option.some(proof.slice(scheme.length))
    : Option.none<string>();
};

export const miniAppLoginOf = (request: Request) =>
  presentedProofOf(request, miniAppScheme);

export const activeOwnerInTelegram = Effect.fnUntraced(
  function* activeOwnerInTelegram(telegramUserId: number) {
    const directory = yield* Directory;
    const owner = yield* directory.findOwnerOnPrimary(
      telegramIdentity(telegramUserId)
    );
    return owner.pipe(
      Option.filter(({ status }) => status === "active"),
      Option.map(({ ownerId }): TelegramOwner => ({ ownerId, telegramUserId }))
    );
  }
);

export const ownerOfMiniApp = Effect.fnUntraced(function* ownerOfMiniApp(
  request: Request,
  env: Env
) {
  const loginData = miniAppLoginOf(request);
  if (Option.isNone(loginData)) {
    return Option.none<TelegramOwner>();
  }
  const login = yield* verifyMiniAppLogin(
    loginData.value,
    env.TELEGRAM_BOT_TOKEN
  );
  return login._tag === "Refused"
    ? Option.none<TelegramOwner>()
    : yield* activeOwnerInTelegram(login.telegramUserId);
});
