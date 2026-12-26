import { Effect, Option, Schema } from "effect";

import { telegramBotUsername } from "../channels/telegram/owner-link.ts";
import {
  deleteTelegramWebhook,
  setTelegramWebhook,
  telegramWebhookAddress,
} from "../channels/telegram/telegram-webhook-address.ts";
import { SetTelegramWebhookRequestSchema } from "./operator-contract.ts";
import type {
  TelegramWebhookRemoval,
  TelegramWebhookSetting,
} from "./operator-contract.ts";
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

const webhookPath = "/telegram/webhook";

const publicOriginOf = (request: Request, env: Env) =>
  originOf(env.EDGE_PUBLIC_URL) ?? new URL(request.url).origin;

const setWebhook = Effect.fnUntraced(function* setWebhook(
  request: Request,
  env: Env,
  { replaceOtherAddress }: typeof SetTelegramWebhookRequestSchema.Type
): Effect.fn.Return<TelegramWebhookSetting, unknown> {
  const bot = telegramConfigOf(env);
  const address = yield* telegramWebhookAddress(bot);
  if (
    address !== "" &&
    !replaceOtherAddress &&
    !isAddressOfInstance(address, request, env)
  ) {
    return {
      webhook: "other-address",
      address: originOf(address) ?? "an unknown address",
    };
  }
  yield* setTelegramWebhook(bot, {
    url: `${publicOriginOf(request, env)}${webhookPath}`,
    secret: env.TELEGRAM_WEBHOOK_SECRET,
  });
  return { webhook: "set", botUsername: yield* telegramBotUsername(bot) };
});

export const handleSetTelegramWebhook = Effect.fnUntraced(
  function* handleSetTelegramWebhook(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
      Effect.flatMap(
        Schema.decodeUnknownEffect(SetTelegramWebhookRequestSchema)
      ),
      Effect.option
    );
    if (Option.isNone(body)) {
      return Response.json(
        {
          error: "Send a JSON body with replaceOtherAddress as true or false.",
        },
        { status: 400 }
      );
    }
    const setting = yield* setWebhook(request, env, body.value).pipe(
      Effect.option
    );
    return Option.isSome(setting)
      ? Response.json(setting.value)
      : Response.json(
          { error: "Telegram did not set the webhook." },
          { status: 502 }
        );
  }
);
