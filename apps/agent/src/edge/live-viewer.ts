import { watchPassScheme } from "@repo/contracts/live-view";
import type { WatchLiveViewAnswer } from "@repo/contracts/live-view";
import { Effect, Option } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { ownerOfDevice } from "./device-authorization.ts";
import {
  activeOwnerInTelegram,
  ownerOfMiniApp,
  presentedProofOf,
} from "./mini-app-owner.ts";
import { newWatchPass, watcherOfPass } from "./watch-pass.ts";
import type { Watcher } from "./watch-pass.ts";

export type KnownViewer =
  | { readonly _tag: "OnDevice"; readonly ownerId: OwnerId }
  | { readonly _tag: "WithPass"; readonly watcher: Watcher };

export type LiveViewer =
  | { readonly _tag: "OnDevice"; readonly ownerId: OwnerId }
  | {
      readonly _tag: "InTelegram";
      readonly ownerId: OwnerId;
      readonly telegramUserId: number;
    };

const watcherOf = (request: Request, env: Env) =>
  Option.match(presentedProofOf(request, watchPassScheme), {
    onNone: () => Effect.succeedNone,
    onSome: (pass) => watcherOfPass(pass, env.TELEGRAM_BOT_TOKEN),
  });

export const knownViewerOf = Effect.fnUntraced(function* knownViewerOf(
  request: Request,
  env: Env
) {
  const watcher = yield* watcherOf(request, env);
  if (Option.isSome(watcher)) {
    return Option.some<KnownViewer>({
      _tag: "WithPass",
      watcher: watcher.value,
    });
  }
  return Option.map(yield* ownerOfDevice(request), (ownerId): KnownViewer => ({
    _tag: "OnDevice",
    ownerId,
  }));
});

const inTelegram = Option.map(
  (owner: { ownerId: OwnerId; telegramUserId: number }): LiveViewer => ({
    _tag: "InTelegram",
    ...owner,
  })
);

export const viewerOfJob = Effect.fnUntraced(function* viewerOfJob(
  known: Option.Option<KnownViewer>,
  { request, env, jobId }: { request: Request; env: Env; jobId: string }
) {
  if (Option.isNone(known)) {
    return inTelegram(yield* ownerOfMiniApp(request, env));
  }
  if (known.value._tag === "OnDevice") {
    return Option.some<LiveViewer>(known.value);
  }
  const { watcher } = known.value;
  return watcher.jobId === jobId
    ? inTelegram(yield* activeOwnerInTelegram(watcher.telegramUserId))
    : Option.none<LiveViewer>();
});

export const mayStillWatch = (viewer: LiveViewer, request: Request) =>
  viewer._tag === "OnDevice"
    ? Effect.map(ownerOfDevice(request), Option.isSome)
    : Effect.map(activeOwnerInTelegram(viewer.telegramUserId), Option.isSome);

export const nextProofOf = (
  viewer: LiveViewer,
  jobId: string,
  env: Env
): Effect.Effect<Pick<WatchLiveViewAnswer, "watchPass">> =>
  viewer._tag === "OnDevice"
    ? Effect.succeed({})
    : Effect.map(
        newWatchPass(
          { telegramUserId: viewer.telegramUserId, jobId },
          env.TELEGRAM_BOT_TOKEN
        ),
        (watchPass) => ({ watchPass })
      );
