import { Duration, Effect, Schema } from "effect";
import { FetchHttpClient } from "effect/http";

import { CloudflareNotReached } from "./cloudflare-not-reached.ts";
import { CloudflareRefused } from "./cloudflare-refused.ts";

export type CloudflareFailure = CloudflareNotReached | CloudflareRefused;

const answerTimeLimit = Duration.seconds(60);

export const fetchText = Effect.fnUntraced(function* fetchText(
  url: URL,
  init: RequestInit
) {
  const fetch = yield* FetchHttpClient.Fetch;
  return yield* Effect.tryPromise({
    try: async () => {
      const response = await fetch(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(Duration.toMillis(answerTimeLimit)),
      });
      return {
        status: response.status,
        headers: response.headers,
        text: await response.text(),
      };
    },
    catch: () =>
      new CloudflareNotReached({
        message: "Cloudflare did not answer. Check the network.",
      }),
  });
});

const unreadableAnswer = (status: number) =>
  new CloudflareRefused({
    status,
    code: undefined,
    detail: "the answer has an unknown shape",
  });

export const decodeAnswer = <A>(
  schema: Schema.Codec<A, unknown>,
  value: unknown,
  status: number
) =>
  Schema.decodeUnknownEffect(schema)(value).pipe(
    Effect.mapError(() => unreadableAnswer(status))
  );

export const decodeAnswerText = <A>(
  schema: Schema.Codec<A, unknown>,
  { text, status }: { readonly text: string; readonly status: number }
) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(text).pipe(
    Effect.mapError(() => unreadableAnswer(status))
  );
