import { Effect, Schema } from "effect";

import { resultSources } from "../approval/result-sources.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { JournalRecord } from "../journal/journal-record.ts";
import type { Journal } from "../journal/journal.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { readResultOfData } from "../model-gateway/script-read.ts";
import type { ScriptReadSink } from "../model-gateway/script-read.ts";
import type { RecordToolCost } from "../model-gateway/usage-ledger.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { changingNothing } from "../receipt/tool-change.ts";
import { refusedWhenPrivate } from "./private-query-refusal.ts";
import type { PrivateQueryRefusalOf } from "./private-query-refusal.ts";
import type { WebSearchFailed } from "./web-search-failed.ts";
import { searchWebToolName, webSearchDestination } from "./web-search-names.ts";
import { webSearchSummaryOf } from "./web-search-summary.ts";
import {
  maxWebSearchQueryCharacters,
  maxWebSearchResults,
} from "./web-search.ts";
import type { WebSearch, WebSearchResult } from "./web-search.ts";

export const webSearchFailedMessage =
  "The web search failed. Tell the Owner that the search failed, and never answer as if you had a result.";

export const webSearchEmptyNotice =
  "The search found no results. Tell the Owner that you found nothing, and never make up a result.";

const SearchWebInput = Schema.Struct({
  query: Schema.String.pipe(
    Schema.check(
      Schema.isPattern(/\S/u),
      Schema.isMaxLength(maxWebSearchQueryCharacters)
    ),
    Schema.annotate({
      description: "What to search the web for, in a few words.",
    })
  ),
  limit: Schema.optionalKey(
    Schema.Int.pipe(
      Schema.check(
        Schema.isBetween({ minimum: 1, maximum: maxWebSearchResults })
      ),
      Schema.annotate({
        description: "How many results to return at most.",
      })
    )
  ),
});

type SearchInput = typeof SearchWebInput.Type;

export const searchWebResultSources = resultSources({
  toolName: searchWebToolName,
  inputSchema: SearchWebInput,
  sourcesOf: () => [webSearchDestination],
});

export interface SearchWebToolServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly webSearch: WebSearch["Service"];
  readonly privateQueryRefusalOf?: PrivateQueryRefusalOf;
  readonly recordToolCost: RecordToolCost;
  readonly journal: Journal["Service"];
  readonly behavior: Pick<
    BehaviorConfig,
    "webSearchDefaultLimit" | "webSearchTimeoutMillis" | "webSearchCostUsd"
  >;
}

const untrustedResultOf = ({ url, title, description }: WebSearchResult) => ({
  url: markUntrustedContent(url),
  title: markUntrustedContent(title),
  description: markUntrustedContent(description),
});

export const searchWebOutputOf = (
  provider: WebSearch["Service"]["provider"],
  results: readonly WebSearchResult[]
) => ({
  provider,
  results: results.map(untrustedResultOf),
  ...(results.length === 0 ? { notice: webSearchEmptyNotice } : {}),
});

type SearchOutput = ReturnType<typeof searchWebOutputOf>;

const keepScriptSearch = (
  scriptRead: ScriptReadSink | undefined,
  provider: WebSearch["Service"]["provider"],
  results: readonly WebSearchResult[]
) =>
  scriptRead?.keep(
    readResultOfData({
      provider,
      results: results.map(({ url, title, description }) => ({
        url,
        title,
        description,
      })),
    })
  );

const journalSearch = (
  journal: Journal["Service"],
  search: Extract<JournalRecord, { readonly _tag: "WebSearched" }>
) =>
  journal
    .append(search)
    .pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The web search was not journaled", cause)
      )
    );

const failedAfterProviderAnswered = (failure: WebSearchFailed) =>
  failure.reason === "invalid_response";

export const searchWebTool = (
  {
    webSearch,
    privateQueryRefusalOf,
    recordToolCost,
    journal,
    behavior,
    progress,
    redactor,
  }: SearchWebToolServices,
  eventId: string
) =>
  recordedTool<SearchInput, SearchOutput, ToolFailed>(
    { eventId, progress, redactor },
    {
      name: searchWebToolName,
      ability: {
        group: "Web",
        hint: "Search the web for facts that are not in your Notes, such as news or opening hours.",
        core: true,
      },
      description:
        "Search the web. It returns a few results, each with a URL, a title, and a short description, and never the content of a page. When your answer uses a result, name its URL as the source.",
      inputSchema: SearchWebInput,
      callClass: "Read",
      outsideDestinationsOf: () => [webSearchDestination],
      resolve: (input) =>
        refusedWhenPrivate(input.query, privateQueryRefusalOf).pipe(
          Effect.as(input)
        ),
      change: changingNothing,
      approvalSummary: ({ query }) =>
        webSearchSummaryOf(webSearch.provider, query),
      hasExternalEffect: true as const,
      failureMessage: webSearchFailedMessage,
      work: (
        { query, limit = behavior.webSearchDefaultLimit },
        { scriptRead }
      ) => {
        const searched = {
          _tag: "WebSearched" as const,
          eventId,
          provider: webSearch.provider,
        };
        const recordSearchCost = recordToolCost({
          task: "web_search",
          eventId,
          costUsd: behavior.webSearchCostUsd[webSearch.provider],
        });
        return webSearch
          .search({
            query,
            limit,
            timeoutMillis: behavior.webSearchTimeoutMillis,
          })
          .pipe(
            Effect.tapError((failure) =>
              failedAfterProviderAnswered(failure)
                ? recordSearchCost
                : Effect.void
            ),
            Effect.tap(() => recordSearchCost),
            Effect.tap((results) =>
              journalSearch(journal, {
                ...searched,
                status: results.length === 0 ? "empty" : "ok",
                resultCount: Math.min(results.length, limit),
              })
            ),
            Effect.map((results) => results.slice(0, limit)),
            Effect.tap((results) =>
              Effect.sync(() =>
                keepScriptSearch(scriptRead, webSearch.provider, results)
              )
            ),
            Effect.map((results) =>
              searchWebOutputOf(webSearch.provider, results)
            ),
            Effect.catchTag("WebSearchFailed", ({ reason }) =>
              journalSearch(journal, {
                ...searched,
                status: "failed",
                reason,
                resultCount: 0,
              }).pipe(
                Effect.andThen(
                  Effect.sync(() =>
                    scriptRead?.keep({ status: "failed", kind: reason })
                  )
                ),
                Effect.andThen(
                  Effect.fail(
                    new ToolFailed({ message: webSearchFailedMessage })
                  )
                )
              )
            )
          );
      },
    }
  );
