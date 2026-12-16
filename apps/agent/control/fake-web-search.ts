import { Option, Schema } from "effect";

export const fakeWebSearchPrefix = "search web: ";

const SearchResultSchema = Schema.fromJsonString(
  Schema.Struct({
    provider: Schema.String,
    results: Schema.Array(Schema.Struct({ url: Schema.String })),
  })
);

const decodeSearchResult = Schema.decodeUnknownOption(SearchResultSchema);

const urlPattern = /https:\/\/\S+/u;

export const firstFoundUrl = (toolResult: string) =>
  Option.getOrUndefined(decodeSearchResult(toolResult))?.results[0]?.url.match(
    urlPattern
  )?.[0];

const answerTo = (toolResult: string) =>
  Option.match(decodeSearchResult(toolResult), {
    onNone: () => `The search gave no result: ${toolResult}`,
    onSome: ({ provider, results }) => {
      const [first] = results;
      return first === undefined
        ? `The search with ${provider} found nothing.`
        : `The search with ${provider} found ${results.length} results. Source: ${urlPattern.exec(first.url)?.[0] ?? "none"}`;
    },
  });

export const fakeWebSearchMessage = (
  ownerText: string,
  toolResult: string | undefined
) =>
  toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-web-search-1",
            type: "function",
            function: {
              name: "search_web",
              arguments: JSON.stringify({
                query: ownerText.slice(fakeWebSearchPrefix.length),
              }),
            },
          },
        ],
      }
    : { role: "assistant", content: answerTo(toolResult) };
