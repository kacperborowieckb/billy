import { Context, DateTime, Effect, Layer, Option, Ref } from "effect";

import { jobRetryMinutes } from "./job-alarm.ts";

const makeInstanceDeleteRetry = Effect.gen(function* makeInstanceDeleteRetry() {
  const retryNotBefore = yield* Ref.make(Option.none<DateTime.Utc>());

  const recordFailedDelete = DateTime.now.pipe(
    Effect.flatMap((now) =>
      Ref.set(
        retryNotBefore,
        Option.some(DateTime.add(now, { minutes: jobRetryMinutes }))
      )
    )
  );

  return {
    retryNotBefore: Ref.get(retryNotBefore),
    recordFailedDelete,
    recordDeleted: Ref.set(retryNotBefore, Option.none()),
  };
});

export class InstanceDeleteRetry extends Context.Service<
  InstanceDeleteRetry,
  Effect.Success<typeof makeInstanceDeleteRetry>
>()("InstanceDeleteRetry") {
  static readonly layer = Layer.effect(
    InstanceDeleteRetry,
    makeInstanceDeleteRetry
  );
}
