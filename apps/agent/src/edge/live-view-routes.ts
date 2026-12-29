import { liveViewDocument, liveViewPolicy } from "@repo/billy-page/live-view";
import {
  StopLiveViewRequestSchema,
  stopLiveViewPath,
  watchLiveViewPath,
  WatchLiveViewRequestSchema,
  watchPassScheme,
} from "@repo/contracts/live-view";
import type {
  LiveViewRefusal,
  WatchLiveViewAnswer,
} from "@repo/contracts/live-view";
import { Clock, Effect, Option } from "effect";
import type { Schema } from "effect";

import type { LiveViewPort } from "../live-view/live-view-port.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { clientAddressOf, isOverLimit } from "./client-limits.ts";
import { bodyOf } from "./json-body.ts";
import {
  activeOwnerInTelegram,
  ownerOfMiniApp,
  presentedProofOf,
} from "./mini-app-owner.ts";
import type { TelegramOwner } from "./mini-app-owner.ts";
import { recordRefusal } from "./refusal-metric.ts";
import { privateHeaders, telegramShellOf } from "./telegram-shell.ts";
import { newWatchPass, watcherOfPass } from "./watch-pass.ts";
import type { Watcher } from "./watch-pass.ts";

const openLimitKeyPrefix = "live-open-";

const stopLimitKeyPrefix = "live-stop-";

const shell = liveViewDocument({
  watchPath: watchLiveViewPath,
  stopPath: stopLiveViewPath,
  watchPassScheme,
});

export const handleOpenLiveView = () =>
  Effect.succeed(telegramShellOf(shell, liveViewPolicy));

const refusalStatuses: Readonly<Record<LiveViewRefusal, number>> = {
  invalid_request: 400,
  not_allowed: 401,
  no_such_job: 404,
  too_many_attempts: 429,
};

const refuse = (refusal: LiveViewRefusal) =>
  Response.json(
    { refusal },
    { status: refusalStatuses[refusal], headers: privateHeaders }
  );

const watcherOf = (request: Request, env: Env) =>
  Option.match(presentedProofOf(request, watchPassScheme), {
    onNone: () => Effect.succeedNone,
    onSome: (pass) => watcherOfPass(pass, env.TELEGRAM_BOT_TOKEN),
  });

const ownerOfWatcher = (watcher: Watcher, jobId: string) =>
  watcher.jobId === jobId
    ? activeOwnerInTelegram(watcher.telegramUserId)
    : Effect.succeed(Option.none<TelegramOwner>());

const answeredForWatcher = <Body extends { readonly jobId: string }>(
  schema: Schema.Codec<Body, unknown>,
  {
    limitKeyPrefix,
    isLimitedWithPass,
    answerOf,
  }: {
    readonly limitKeyPrefix: string;
    readonly isLimitedWithPass: boolean;
    readonly answerOf: (
      port: Rpc.Stub<LiveViewPort>,
      body: Body
    ) => Promise<object | undefined>;
  }
) =>
  Effect.fnUntraced(function* answeredForWatcherEffect(
    request: Request,
    env: Env
  ) {
    const startedAt = yield* Clock.currentTimeMillis;
    const watcher = yield* watcherOf(request, env);
    if (
      (isLimitedWithPass || Option.isNone(watcher)) &&
      (yield* isOverLimit(
        env.DEVICE_SOCKET_RATE_LIMIT,
        `${limitKeyPrefix}${clientAddressOf(request)}`,
        startedAt
      ))
    ) {
      return refuse("too_many_attempts");
    }
    const body = yield* bodyOf(request, schema, {
      onExcessProperty: "error",
    });
    if (Option.isNone(body)) {
      return refuse("invalid_request");
    }
    const { jobId } = body.value;
    const owner = yield* Option.match(watcher, {
      onNone: () => ownerOfMiniApp(request, env),
      onSome: (known) => ownerOfWatcher(known, jobId),
    });
    if (Option.isNone(owner)) {
      yield* recordRefusal("owner_proof_refused", undefined, startedAt);
      return refuse("not_allowed");
    }
    const { ownerId, telegramUserId } = owner.value;
    const answer = yield* Effect.tryPromise(async () => {
      const personalAgent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      using port = await personalAgent.liveView();
      return await answerOf(port, body.value);
    });
    if (answer === undefined) {
      return refuse("no_such_job");
    }
    if (Option.isNone(yield* activeOwnerInTelegram(telegramUserId))) {
      return refuse("not_allowed");
    }
    const watchPass = yield* newWatchPass(
      { telegramUserId, jobId },
      env.TELEGRAM_BOT_TOKEN
    );
    return Response.json({ ...answer, watchPass }, { headers: privateHeaders });
  });

export const handleWatchLiveView = answeredForWatcher(
  WatchLiveViewRequestSchema,
  {
    limitKeyPrefix: openLimitKeyPrefix,
    isLimitedWithPass: false,
    answerOf: async (port, request) => {
      const view = await port.watch(request);
      return view === undefined
        ? undefined
        : ({ view } satisfies WatchLiveViewAnswer);
    },
  }
);

export const handleStopLiveView = answeredForWatcher(
  StopLiveViewRequestSchema,
  {
    limitKeyPrefix: stopLimitKeyPrefix,
    isLimitedWithPass: true,
    answerOf: async (port, request) => await port.stop(request),
  }
);
