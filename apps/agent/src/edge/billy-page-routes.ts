import {
  telegramPageDocument,
  telegramPolicy,
} from "@repo/billy-page/telegram-page";
import {
  askAboutPagePath,
  AskAboutPageRequestSchema,
  CurrentPageSourceRequestSchema,
  currentPageSourcePath,
  LastPageValuesRequestSchema,
  lastPageValuesPath,
  SharePageRequestSchema,
  sharePagePath,
  updatePagePath,
  UpdatePageRequestSchema,
} from "@repo/contracts/billy-page";
import type { PageRefusal } from "@repo/contracts/billy-page";
import { Clock, Effect, Option, Schema } from "effect";

import { appChannelName } from "../channels/app/mobile-channel.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import { telegramChannelName } from "../channels/telegram/telegram-channel.ts";
import { telegramIdentity } from "../channels/telegram/telegram-identity.ts";
import { Directory } from "../directory/directory.ts";
import type { OwnerId } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { clientAddressOf, isOverLimit } from "./client-limits.ts";
import { presentedDeviceOf } from "./device-authorization.ts";
import { verifyMiniAppLogin } from "./mini-app-login.ts";
import { recordRefusal } from "./refusal-metric.ts";

const miniAppScheme = "tma ";

const pageLimitKeyPrefix = "pages-";

const pageShareLimitKeyPrefix = "page-share-";

const pageAskLimitKeyPrefix = "page-ask-";

const pageListLimitKeyPrefix = "page-list-";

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
  sharePath: sharePagePath,
  updatePath: updatePagePath,
  askPath: askAboutPagePath,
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

const ownerOfDevice = (request: Request) =>
  presentedDeviceOf(request).pipe(
    Effect.map((device) =>
      device._tag === "Active"
        ? Option.some(device.ownerId)
        : Option.none<OwnerId>()
    )
  );

const ownerOfMiniApp = Effect.fnUntraced(function* ownerOfMiniApp(
  loginData: string,
  env: Env
) {
  const login = yield* verifyMiniAppLogin(loginData, env.TELEGRAM_BOT_TOKEN);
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

const proofOf = (request: Request) =>
  request.headers.get("Authorization") ?? "";

const channelOfProof = (request: Request): ChannelName =>
  proofOf(request).startsWith(miniAppScheme)
    ? telegramChannelName
    : appChannelName;

const ownerInTelegram = (request: Request, env: Env) =>
  channelOfProof(request) === telegramChannelName
    ? ownerOfMiniApp(proofOf(request).slice(miniAppScheme.length), env)
    : Effect.succeedNone;

const pageOwnerOf = (request: Request, env: Env) =>
  channelOfProof(request) === telegramChannelName
    ? ownerInTelegram(request, env)
    : ownerOfDevice(request);

const refuseProof = (startedAt: number) =>
  recordRefusal("owner_proof_refused", undefined, startedAt).pipe(
    Effect.as(refuse("not_allowed"))
  );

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
    body: Body,
    shownIn: ChannelName
  ) => Promise<object | undefined>,
  ownerOf: typeof pageOwnerOf = pageOwnerOf
) =>
  Effect.fnUntraced(function* answeredForOwnerEffect(
    request: Request,
    env: Env
  ) {
    const startedAt = yield* Clock.currentTimeMillis;
    const ownerId = yield* ownerOf(request, env);
    if (Option.isNone(ownerId)) {
      return yield* refuseProof(startedAt);
    }
    const body = yield* bodyOf(request, schema);
    if (Option.isNone(body)) {
      return refuse("invalid_request");
    }
    const pages = yield* pagesOfOwner(env, ownerId.value);
    return answerWith(
      yield* Effect.tryPromise(() =>
        answerOf(pages, body.value, channelOfProof(request))
      )
    );
  });

const openPage = answeredForOwner(
  LastPageValuesRequestSchema,
  async (pages, { pageId }) => await pages.lastValues(pageId)
);

const updatePage = answeredForOwner(
  UpdatePageRequestSchema,
  async (pages, { pageId }) => await pages.update(pageId)
);

const withinLimit = <Failure, Services>(
  limitKeyPrefix: string,
  answer: (
    request: Request,
    env: Env
  ) => Effect.Effect<Response, Failure, Services>
) =>
  Effect.fnUntraced(function* withinLimitEffect(request: Request, env: Env) {
    const startedAt = yield* Clock.currentTimeMillis;
    return (yield* isOverLimit(
      env.DEVICE_SOCKET_RATE_LIMIT,
      `${limitKeyPrefix}${clientAddressOf(request)}`,
      startedAt
    ))
      ? refuse("too_many_attempts")
      : yield* answer(request, env);
  });

const listPagesOfDevice = Effect.fnUntraced(function* listPagesOfDevice(
  request: Request,
  env: Env
) {
  const startedAt = yield* Clock.currentTimeMillis;
  const ownerId = yield* ownerOfDevice(request);
  if (Option.isNone(ownerId)) {
    return yield* refuseProof(startedAt);
  }
  const pages = yield* pagesOfOwner(env, ownerId.value);
  return answerWith(yield* Effect.tryPromise(() => pages.list()));
});

export const handleListPages = withinLimit(
  pageListLimitKeyPrefix,
  listPagesOfDevice
);

export const handleLastPageValues = withinLimit(pageLimitKeyPrefix, openPage);

export const handleUpdatePage = withinLimit(pageLimitKeyPrefix, updatePage);

export const handleCurrentPageSource = answeredForOwner(
  CurrentPageSourceRequestSchema,
  async (pages, request) => await pages.currentSource(request)
);

export const handleSharePage = withinLimit(
  pageShareLimitKeyPrefix,
  answeredForOwner(
    SharePageRequestSchema,
    async (pages, request, shownIn) => await pages.share(request, shownIn)
  )
);

export const handleAskAboutPage = withinLimit(
  pageAskLimitKeyPrefix,
  answeredForOwner(
    AskAboutPageRequestSchema,
    async (pages, { pageId }) => await pages.ask(pageId),
    ownerInTelegram
  )
);
