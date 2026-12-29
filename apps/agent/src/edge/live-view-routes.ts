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
  knownViewerOf,
  mayStillWatch,
  nextProofOf,
  viewerOfJob,
} from "./live-viewer.ts";
import { recordRefusal } from "./refusal-metric.ts";
import { privateHeaders, telegramShellOf } from "./telegram-shell.ts";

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

const answeredForViewer = <Body extends { readonly jobId: string }>(
  schema: Schema.Codec<Body, unknown>,
  {
    limitKeyPrefix,
    isLimitedWhenKnown,
    answerOf,
  }: {
    readonly limitKeyPrefix: string;
    readonly isLimitedWhenKnown: boolean;
    readonly answerOf: (
      port: Rpc.Stub<LiveViewPort>,
      body: Body
    ) => Promise<object | undefined>;
  }
) =>
  Effect.fnUntraced(function* answeredForViewerEffect(
    request: Request,
    env: Env
  ) {
    const startedAt = yield* Clock.currentTimeMillis;
    const known = yield* knownViewerOf(request, env);
    if (
      (isLimitedWhenKnown || Option.isNone(known)) &&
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
    const viewer = yield* viewerOfJob(known, { request, env, jobId });
    if (Option.isNone(viewer)) {
      yield* recordRefusal("owner_proof_refused", undefined, startedAt);
      return refuse("not_allowed");
    }
    const { ownerId } = viewer.value;
    const answer = yield* Effect.tryPromise(async () => {
      const personalAgent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      using port = await personalAgent.liveView();
      return await answerOf(port, body.value);
    });
    if (answer === undefined) {
      return refuse("no_such_job");
    }
    if (!(yield* mayStillWatch(viewer.value, request))) {
      return refuse("not_allowed");
    }
    const nextProof = yield* nextProofOf(viewer.value, jobId, env);
    return Response.json(
      { ...answer, ...nextProof },
      { headers: privateHeaders }
    );
  });

export const handleWatchLiveView = answeredForViewer(
  WatchLiveViewRequestSchema,
  {
    limitKeyPrefix: openLimitKeyPrefix,
    isLimitedWhenKnown: false,
    answerOf: async (port, request) => {
      const view = await port.watch(request);
      return view === undefined
        ? undefined
        : ({ view } satisfies WatchLiveViewAnswer);
    },
  }
);

export const handleStopLiveView = answeredForViewer(StopLiveViewRequestSchema, {
  limitKeyPrefix: stopLimitKeyPrefix,
  isLimitedWhenKnown: true,
  answerOf: async (port, request) => await port.stop(request),
});
