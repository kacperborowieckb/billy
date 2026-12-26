import { DateTime, Effect, Option } from "effect";

import {
  ownerLinkUrlOf,
  telegramBotUsername,
} from "../channels/telegram/owner-link.ts";
import { Directory } from "../directory/directory.ts";
import type { OwnerId } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { sha256Hex } from "../sha256-hex.ts";
import type { Claim, ClaimLink } from "./operator-contract.ts";
import { newOwnerLinkCode, ownerLinkExpiryAfter } from "./owner-link-code.ts";
import { bearerToken, matchesSecret } from "./secret.ts";

const json = (status: number, body: unknown) => Response.json(body, { status });

const isOperator = (request: Request, env: Env) =>
  matchesSecret(bearerToken(request), env.OPERATOR_TOKEN);

const unauthorized = () => new Response(null, { status: 401 });

export const handleAddClaimLink = Effect.fnUntraced(
  function* handleAddClaimLink(request: Request, env: Env) {
    if (!isOperator(request, env)) {
      return unauthorized();
    }
    const botUsername = yield* telegramBotUsername({
      apiUrl: env.TELEGRAM_API_URL,
      botToken: env.TELEGRAM_BOT_TOKEN,
    }).pipe(Effect.option);
    if (Option.isNone(botUsername)) {
      return json(502, { error: "Telegram did not give the name of the bot." });
    }
    const directory = yield* Directory;
    const code = yield* newOwnerLinkCode;
    const now = yield* DateTime.now;
    const expiresAt = ownerLinkExpiryAfter(now);
    const isStored = yield* directory.replaceClaim({
      codeHash: yield* sha256Hex(code),
      createdAt: DateTime.formatIso(now),
      expiresAt,
    });
    return isStored
      ? json(201, {
          link: ownerLinkUrlOf(botUsername.value, { kind: "claim", code }),
          expiresAt,
        } satisfies ClaimLink)
      : json(409, {
          error: "This Instance has an Owner, so it takes no claim link.",
        });
  }
);

const firstMessageTo = (env: Env, ownerId: OwnerId) =>
  Effect.tryPromise(async () => {
    const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
    using reports = await agent.operatorReports();
    return await reports.firstMessage();
  }).pipe(
    Effect.tapError(() => Effect.logError("The first message was not read")),
    Effect.option
  );

export const handleReadClaim = Effect.fnUntraced(function* handleReadClaim(
  request: Request,
  env: Env
) {
  if (!isOperator(request, env)) {
    return unauthorized();
  }
  const directory = yield* Directory;
  const status = yield* directory.claimStatus(
    DateTime.formatIso(yield* DateTime.now)
  );
  if (status.state !== "claimed") {
    return json(200, status satisfies Claim);
  }
  const firstMessage = yield* firstMessageTo(env, status.ownerId);
  return Option.isNone(firstMessage)
    ? json(502, { error: "The Personal Agent did not answer." })
    : json(200, {
        ...status,
        firstMessage: firstMessage.value,
      } satisfies Claim);
});
