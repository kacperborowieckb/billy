import { Effect } from "effect";

import { recordRefusal } from "./refusal-metric.ts";

export const clientAddressOf = (request: Request) =>
  request.headers.get("CF-Connecting-IP") ?? "unknown";

export const isOverLimit = Effect.fnUntraced(function* isOverLimit(
  limiter: RateLimit,
  key: string,
  startedAt: number
) {
  const { success } = yield* Effect.promise(() => limiter.limit({ key }));
  if (!success) {
    yield* recordRefusal("rate_limited", undefined, startedAt);
  }
  return !success;
});
