import { Effect, Layer, Schema } from "effect";

import type { WebSearchProvider } from "../personal-agent/storage-values.ts";
import { WebSearchFailed } from "./web-search-failed.ts";
import { WebSearch } from "./web-search.ts";
import type { WebSearchQuery } from "./web-search.ts";

export type WebSearchBinding = Partial<Pick<Ai, "websearch">>;

export interface WebSearchRoute {
  readonly gatewayId: string;
  readonly provider: WebSearchProvider;
}

const ResponseSchema = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      url: Schema.String,
      title: Schema.String,
      description: Schema.optionalKey(Schema.NullOr(Schema.String)),
    })
  ),
});

const decodeResponse = Schema.decodeUnknownEffect(ResponseSchema);

const failedBecause = (reason: WebSearchFailed["reason"]) =>
  new WebSearchFailed({ reason });

const canSearch = (
  binding: WebSearchBinding | undefined
): binding is Pick<Ai, "websearch"> => typeof binding?.websearch === "function";

const responseOf = (
  binding: WebSearchBinding | undefined,
  request: Parameters<Ai["websearch"]>[0]
) =>
  canSearch(binding)
    ? Effect.tryPromise({
        try: () => binding.websearch(request),
        catch: () => failedBecause("request_failed"),
      })
    : Effect.fail(failedBecause("binding_unavailable"));

const itemsOf = (response: Response) =>
  response.ok
    ? Effect.tryPromise(() => response.json()).pipe(
        Effect.flatMap(decodeResponse),
        Effect.mapError(() => failedBecause("invalid_response")),
        Effect.map(({ items }) => items)
      )
    : Effect.fail(failedBecause("http_error"));

export const bindingWebSearch = (
  binding: WebSearchBinding | undefined,
  { gatewayId, provider }: WebSearchRoute
) =>
  Layer.succeed(WebSearch, {
    isOn: true,
    provider,
    search: ({ query, limit, timeoutMillis }: WebSearchQuery) =>
      responseOf(binding, { gatewayId, provider, query, limit }).pipe(
        Effect.flatMap(itemsOf),
        Effect.map((items) =>
          items.slice(0, limit).map(({ url, title, description }) => ({
            url,
            title,
            description: description ?? "",
          }))
        ),
        Effect.timeoutOrElse({
          duration: `${timeoutMillis} millis`,
          orElse: () => Effect.fail(failedBecause("timed_out")),
        })
      ),
  });
