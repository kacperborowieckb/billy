import { DateTime, Duration, Effect, Option, Schema } from "effect";

import { base64UrlOf } from "../base64-url.ts";
import {
  inviteLinkOf,
  telegramBotUsername,
} from "../channels/telegram/invite-link.ts";
import { Directory } from "../directory/directory.ts";
import { sha256Hex } from "../sha256-hex.ts";
import {
  AddInviteRequestSchema,
  CancelInviteRequestSchema,
} from "./operator-contract.ts";
import type {
  AddInviteResponse,
  CancelledInvite,
  InviteList,
} from "./operator-contract.ts";
import { bearerToken, matchesSecret } from "./secret.ts";

const inviteLifetimeDays = 7;

const inviteCodeBytes = 32;

const json = (status: number, body: unknown) => Response.json(body, { status });

const isOperator = (request: Request, env: Env) =>
  matchesSecret(bearerToken(request), env.OPERATOR_TOKEN);

const unauthorized = () => new Response(null, { status: 401 });

const newInviteCode = Effect.sync(() =>
  base64UrlOf(crypto.getRandomValues(new Uint8Array(inviteCodeBytes)))
);

export const handleAddInvite = Effect.fnUntraced(function* handleAddInvite(
  request: Request,
  env: Env
) {
  if (!isOperator(request, env)) {
    return unauthorized();
  }
  const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(AddInviteRequestSchema)),
    Effect.option
  );
  if (Option.isNone(body)) {
    return json(400, {
      error:
        "Send a JSON body with a friendLabel and an inviterName of 1 to 64 characters.",
    });
  }
  const botUsername = yield* telegramBotUsername({
    apiUrl: env.TELEGRAM_API_URL,
    botToken: env.TELEGRAM_BOT_TOKEN,
  }).pipe(Effect.option);
  if (Option.isNone(botUsername)) {
    return json(502, { error: "Telegram did not give the name of the bot." });
  }
  const code = yield* newInviteCode;
  const now = yield* DateTime.now;
  const invite = {
    inviteId: crypto.randomUUID(),
    friendLabel: body.value.friendLabel,
    expiresAt: DateTime.formatIso(
      DateTime.addDuration(now, Duration.days(inviteLifetimeDays))
    ),
  };
  const directory = yield* Directory;
  yield* directory.addInvite({
    ...invite,
    codeHash: yield* sha256Hex(code),
    inviterName: body.value.inviterName,
    createdAt: DateTime.formatIso(now),
  });
  return json(201, {
    ...invite,
    link: inviteLinkOf(botUsername.value, code),
  } satisfies AddInviteResponse);
});

export const handleListInvites = Effect.fnUntraced(function* handleListInvites(
  request: Request,
  env: Env
) {
  if (!isOperator(request, env)) {
    return unauthorized();
  }
  const directory = yield* Directory;
  const now = DateTime.formatIso(yield* DateTime.now);
  return json(200, {
    invites: yield* directory.listInvites(now),
  } satisfies InviteList);
});

export const handleCancelInvite = Effect.fnUntraced(
  function* handleCancelInvite(request: Request, env: Env) {
    if (!isOperator(request, env)) {
      return unauthorized();
    }
    const body = yield* Effect.tryPromise(() => request.json<unknown>()).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(CancelInviteRequestSchema)),
      Effect.option
    );
    if (Option.isNone(body)) {
      return json(400, { error: "Send a JSON body with an inviteId." });
    }
    const { inviteId } = body.value;
    const directory = yield* Directory;
    const now = DateTime.formatIso(yield* DateTime.now);
    const cancel = yield* directory.cancelInvite(inviteId, now);
    switch (cancel) {
      case "Cancelled": {
        return json(200, { cancelled: inviteId } satisfies CancelledInvite);
      }
      case "AlreadyUsed": {
        return json(409, { error: "A friend already used this invite." });
      }
      case "NoSuchInvite": {
        return json(404, { error: "The Directory has no such invite." });
      }
      default: {
        return cancel satisfies never;
      }
    }
  }
);
