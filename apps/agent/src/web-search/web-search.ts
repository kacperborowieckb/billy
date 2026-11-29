import { Context, Schema } from "effect";
import type { Effect } from "effect";

import { webSearchProviders } from "../personal-agent/storage-values.ts";
import type { WebSearchProvider } from "../personal-agent/storage-values.ts";
import type { WebSearchFailed } from "./web-search-failed.ts";

export const WebSearchProviderSchema = Schema.Literals(webSearchProviders);

export const maxWebSearchQueryCharacters = 1024;

export const maxWebSearchResults = 10;

export interface WebSearchQuery {
  readonly query: string;
  readonly limit: number;
  readonly timeoutMillis: number;
}

export interface WebSearchResult {
  readonly url: string;
  readonly title: string;
  readonly description: string;
}

export class WebSearch extends Context.Service<
  WebSearch,
  {
    readonly provider: WebSearchProvider;
    readonly search: (
      query: WebSearchQuery
    ) => Effect.Effect<readonly WebSearchResult[], WebSearchFailed>;
  }
>()("WebSearch") {}
