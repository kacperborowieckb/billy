import { Context, Deferred, Effect, Layer, Option, Semaphore } from "effect";
import type { Scope } from "effect";

import type { BrowserFailed } from "../browser/browser-failed.ts";
import type { PagePicture } from "../browser/browser-look.ts";

export interface OpenBrowser {
  readonly picture: Effect.Effect<PagePicture, BrowserFailed>;
  readonly doing: () => string;
}

export interface OpenBrowserOfJob extends OpenBrowser {
  readonly jobId: string;
}

export class BrowserTaskQueue extends Context.Service<
  BrowserTaskQueue,
  {
    readonly turn: Effect.Effect<void, never, Scope.Scope>;
    readonly untilEnded: Effect.Effect<void>;
    readonly endEveryTask: Effect.Effect<void>;
    readonly whileOpen: (
      browser: OpenBrowserOfJob
    ) => Effect.Effect<void, never, Scope.Scope>;
    readonly openBrowser: Effect.Effect<Option.Option<OpenBrowserOfJob>>;
  }
>()("BrowserTaskQueue") {
  static readonly layer = Layer.effect(
    BrowserTaskQueue,
    Effect.gen(function* makeBrowserTaskQueue() {
      const oneTask = yield* Semaphore.make(1);
      let open = Option.none<OpenBrowserOfJob>();
      let end = yield* Deferred.make<undefined>();
      return {
        turn: Semaphore.takeScoped(oneTask, 1),
        untilEnded: Effect.suspend(() => Effect.asVoid(Deferred.await(end))),
        endEveryTask: Effect.suspend(() => {
          const ended = end;
          end = Deferred.makeUnsafe<undefined>();
          return Effect.asVoid(Deferred.succeed(ended, undefined));
        }),
        whileOpen: (browser) =>
          Effect.acquireRelease(
            Effect.sync(() => {
              open = Option.some(browser);
            }),
            () =>
              Effect.sync(() => {
                open = Option.none();
              })
          ),
        openBrowser: Effect.sync(() => open),
      };
    })
  );
}
