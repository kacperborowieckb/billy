import { Effect } from "effect";

import type { PageReader } from "../page-read/page-reader.ts";
import type { WebSearch, WebSearchResult } from "../web-search/web-search.ts";

export const cutReadMark = " [cut here]";

export const textWithinBytes = (text: string, maxBytes: number) => {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= maxBytes) {
    return text;
  }
  const kept = new TextDecoder().decode(
    bytes.slice(0, Math.max(0, maxBytes - cutReadMark.length)),
    { stream: true }
  );
  return `${kept}${cutReadMark}`;
};

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

const resultWithin = (
  { url, title, description }: WebSearchResult,
  maxBytes: number
): WebSearchResult => ({
  url,
  title,
  description: textWithinBytes(
    description,
    maxBytes - bytesOf(url) - bytesOf(title)
  ),
});

export const webSearchWithin = (
  webSearch: WebSearch["Service"],
  maxBytes: number
): WebSearch["Service"] => ({
  provider: webSearch.provider,
  search: (query) =>
    webSearch.search(query).pipe(
      Effect.map((results) => results.slice(0, query.limit)),
      Effect.map((results) =>
        results.map((result) =>
          resultWithin(result, Math.floor(maxBytes / results.length))
        )
      )
    ),
});

export const pageReaderWithin = (
  pageReader: PageReader["Service"],
  maxBytes: number
): PageReader["Service"] => ({
  read: (request) =>
    pageReader.read(request).pipe(
      Effect.map((page) => ({
        ...page,
        markdown: textWithinBytes(page.markdown, maxBytes),
      }))
    ),
});
