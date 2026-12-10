import { withVisibleCharacters } from "../approval/visible-characters.ts";
import { webSearchProviders } from "../personal-agent/storage-values.ts";
import type { WebSearchProvider } from "../personal-agent/storage-values.ts";

const quotedQuery = (query: string) =>
  withVisibleCharacters(JSON.stringify(query));

const summaryOpening = "Web search with";

export const webSearchSummaryOf = (
  provider: WebSearchProvider,
  query: string
) => `${summaryOpening} ${provider}: ${quotedQuery(query)}`;

const summaryPattern = new RegExp(
  `(?<opening>${summaryOpening} (?:${webSearchProviders.join("|")}): )"(?:[^"\\\\\\n]|\\\\.)*"`,
  "gu"
);

export const withoutQueriesOfSummaries = (text: string, replacement: string) =>
  text.replaceAll(summaryPattern, `$<opening>${replacement}`);
