import { Effect, Option } from "effect";

import {
  deleteTelegramWebhook,
  telegramWebhookAddress,
} from "../channels/telegram/telegram-webhook-address.ts";
import type { TelegramWebhookRemoval } from "./operator-contract.ts";
import { bearerToken, matchesSecret } from "./secret.ts";
import { telegramConfigOf } from "./telegram-config.ts";

const originOf = (address: string) =>
  URL.canParse(address) ? new URL(address).origin : undefined;

const isAddressOfInstance = (address: string, request: Request, env: Env) => {
  const origin = originOf(address);
  return (
    origin !== undefined &&
    [originOf(request.url), originOf(env.EDGE_PUBLIC_URL)].includes(origin)
  );
};

const removeWebhook = Effect.fnUntraced(function* removeWebhook(
  request: Request,
  env: Env
): Effect.fn.Return<TelegramWebhookRemoval, unknown> {
  const bot = telegramConfigOf(env);
  const address = yield* telegramWebhookAddress(bot);
  if (address === "") {
    return { webhook: "not-set" };
  }
  if (!isAddressOfInstance(address, request, env)) {
    return { webhook: "other-address" };
  }
  yield* deleteTelegramWebhook(bot);
  return { webhook: "removed" };
});

export const handleRemoveTelegramWebhook = Effect.fnUntraced(
  function* handleRemoveTelegramWebhook(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const removal = yield* removeWebhook(request, env).pipe(Effect.option);
    return Option.isSome(removal)
      ? Response.json(removal.value)
      : Response.json(
          { error: "Telegram did not remove the webhook." },
          { status: 502 }
        );
  }
);
