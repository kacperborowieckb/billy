import { Context, Layer, Schema } from "effect";
import type { Effect } from "effect";

import { webSearchProviders } from "../personal-agent/storage-values.ts";
import type { WebSearchProvider } from "../personal-agent/storage-values.ts";
import type { WebSearchFailed } from "./web-search-failed.ts";

export const webSearchProviderVar = "WEB_SEARCH_PROVIDER";

export const webSearchOff = "off";

export const webSearchSettings = [...webSearchProviders, webSearchOff] as const;

export const WebSearchSettingSchema = Schema.Literals(webSearchSettings);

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

export interface WebSearchEngine {
  readonly provider: WebSearchProvider;
  readonly search: (
    query: WebSearchQuery
  ) => Effect.Effect<readonly WebSearchResult[], WebSearchFailed>;
}

export class WebSearch extends Context.Service<
  WebSearch,
  (WebSearchEngine & { readonly isOn: true }) | { readonly isOn: false }
>()("WebSearch") {}

export const noWebSearch = Layer.succeed(WebSearch, { isOn: false });
