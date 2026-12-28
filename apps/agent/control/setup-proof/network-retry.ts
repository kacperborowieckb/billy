import { Data, Effect, Schedule } from "effect";

export class StandInNotReached extends Data.TaggedError("StandInNotReached")<{
  readonly message: string;
}> {}

const networkFailureTags: ReadonlySet<string> = new Set([
  "CloudflareNotReached",
  "StandInNotReached",
]);

const isNetworkFailure = ({ _tag: tag }: { readonly _tag: string }) =>
  networkFailureTags.has(tag);

const retriesAfterFailure = 7;

export const retryOnNetworkFailure = <
  A,
  E extends { readonly _tag: string },
  R,
>(
  effect: Effect.Effect<A, E, R>
) =>
  effect.pipe(
    Effect.retry({
      schedule: Schedule.exponential("500 millis"),
      times: retriesAfterFailure,
      while: isNetworkFailure,
    })
  );
