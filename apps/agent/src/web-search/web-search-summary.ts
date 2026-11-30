import { webSearchProviders } from "../personal-agent/storage-values.ts";
import type { WebSearchProvider } from "../personal-agent/storage-values.ts";

const charactersThatTheOwnerCannotSee =
  /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u{2800}]|(?! )\p{Zs}/gu;

const escaped = (character: string) =>
  `\\u{${(character.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`;

const quotedQuery = (query: string) =>
  JSON.stringify(query).replaceAll(charactersThatTheOwnerCannotSee, escaped);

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
