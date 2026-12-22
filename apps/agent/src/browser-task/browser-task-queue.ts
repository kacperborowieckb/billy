import { Context, Deferred, Effect, Layer, Semaphore } from "effect";
import type { Scope } from "effect";

export class BrowserTaskQueue extends Context.Service<
  BrowserTaskQueue,
  {
    readonly turn: Effect.Effect<void, never, Scope.Scope>;
    readonly untilEnded: Effect.Effect<void>;
    readonly endEveryTask: Effect.Effect<void>;
  }
>()("BrowserTaskQueue") {
  static readonly layer = Layer.effect(
    BrowserTaskQueue,
    Effect.gen(function* makeBrowserTaskQueue() {
      const oneTask = yield* Semaphore.make(1);
      let end = yield* Deferred.make<undefined>();
      return {
        turn: Semaphore.takeScoped(oneTask, 1),
        untilEnded: Effect.suspend(() => Effect.asVoid(Deferred.await(end))),
        endEveryTask: Effect.suspend(() => {
          const ended = end;
          end = Deferred.makeUnsafe<undefined>();
          return Effect.asVoid(Deferred.succeed(ended, undefined));
        }),
      };
    })
  );
}
