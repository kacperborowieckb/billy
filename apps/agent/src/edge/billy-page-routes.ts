import {
  telegramPageDocument,
  telegramPolicy,
} from "@repo/billy-page/telegram-page";
import {
  CurrentPageSourceRequestSchema,
  currentPageSourcePath,
  LastPageValuesRequestSchema,
  lastPageValuesPath,
} from "@repo/contracts/billy-page";
import type { PageRefusal } from "@repo/contracts/billy-page";
import { Clock, Effect, Option, Schema } from "effect";

import { telegramIdentity } from "../channels/telegram/telegram-identity.ts";
import { Directory } from "../directory/directory.ts";
import type { OwnerId } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { clientAddressOf, isOverLimit } from "./client-limits.ts";
import { verifyMiniAppLogin } from "./mini-app-login.ts";
import { recordRefusal } from "./refusal-metric.ts";

const miniAppScheme = "tma ";

const pageLimitKeyPrefix = "pages-";

const telegramWebOrigin = "https://web.telegram.org";

const privateHeaders = { "Cache-Control": "no-store" };

const shellHeaders = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": `${telegramPolicy}; frame-ancestors ${telegramWebOrigin}`,
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  ...privateHeaders,
};

const shell = telegramPageDocument({
  lastValuesPath: lastPageValuesPath,
  currentSourcePath: currentPageSourcePath,
});

export const handleOpenPage = () =>
  Effect.succeed(new Response(shell, { headers: shellHeaders }));

const refusalStatuses: Readonly<Record<PageRefusal, number>> = {
  invalid_request: 400,
  not_allowed: 401,
  no_such_page: 404,
  too_many_attempts: 429,
};

const refuse = (refusal: PageRefusal) =>
  Response.json(
    { refusal },
    { status: refusalStatuses[refusal], headers: privateHeaders }
  );

const answerWith = (answer: object | undefined) =>
  answer === undefined
    ? refuse("no_such_page")
    : Response.json(answer, { headers: privateHeaders });

const pageOwnerOf = Effect.fnUntraced(function* pageOwnerOf(
  request: Request,
  env: Env
) {
  const proof = request.headers.get("Authorization") ?? "";
  if (!proof.startsWith(miniAppScheme)) {
    return Option.none<OwnerId>();
  }
  const login = yield* verifyMiniAppLogin(
    proof.slice(miniAppScheme.length),
    env.TELEGRAM_BOT_TOKEN
  );
  if (login._tag === "Refused") {
    return Option.none<OwnerId>();
  }
  const directory = yield* Directory;
  const owner = yield* directory.findOwnerOnPrimary(
    telegramIdentity(login.telegramUserId)
  );
  return owner.pipe(
    Option.filter(({ status }) => status === "active"),
    Option.map(({ ownerId }) => ownerId)
  );
});

const bodyOf = <Body>(request: Request, schema: Schema.Codec<Body, unknown>) =>
  Effect.tryPromise(() => request.json()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.option
  );

const pagesOfOwner = (env: Env, ownerId: OwnerId) =>
  Effect.tryPromise(async () => {
    const personalAgent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
    return personalAgent.billyPages();
  });

const answeredForOwner = <Body>(
  schema: Schema.Codec<Body, unknown>,
  answerOf: (
    pages: Effect.Success<ReturnType<typeof pagesOfOwner>>,
    body: Body
  ) => Promise<object | undefined>
) =>
  Effect.fnUntraced(function* answeredForOwnerEffect(
    request: Request,
    env: Env
  ) {
    const startedAt = yield* Clock.currentTimeMillis;
    const ownerId = yield* pageOwnerOf(request, env);
    if (Option.isNone(ownerId)) {
      yield* recordRefusal("owner_proof_refused", undefined, startedAt);
      return refuse("not_allowed");
    }
    const body = yield* bodyOf(request, schema);
    if (Option.isNone(body)) {
      return refuse("invalid_request");
    }
    const pages = yield* pagesOfOwner(env, ownerId.value);
    return answerWith(
      yield* Effect.tryPromise(() => answerOf(pages, body.value))
    );
  });

const openPage = answeredForOwner(
  LastPageValuesRequestSchema,
  async (pages, { pageId }) => await pages.lastValues(pageId)
);

export const handleLastPageValues = Effect.fnUntraced(
  function* handleLastPageValues(request: Request, env: Env) {
    const startedAt = yield* Clock.currentTimeMillis;
    return (yield* isOverLimit(
      env.DEVICE_SOCKET_RATE_LIMIT,
      `${pageLimitKeyPrefix}${clientAddressOf(request)}`,
      startedAt
    ))
      ? refuse("too_many_attempts")
      : yield* openPage(request, env);
  }
);

export const handleCurrentPageSource = answeredForOwner(
  CurrentPageSourceRequestSchema,
  async (pages, request) => await pages.currentSource(request)
);
