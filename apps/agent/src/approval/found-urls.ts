import { Option, Predicate } from "effect";

import { runBrowserTaskToolName } from "../browser-task/browser-task-names.ts";
import { readFileToolName } from "../file/file-tool-names.ts";
import { webJobTextIn } from "../file/web-job-text.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { pageAddressOf } from "../page-read/page-url.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import type { ToolResultOfTurn } from "./source-connections.ts";

const urlPattern = /https?:\/\/[^\s<>"'`]+/giu;

const onlyClosingPunctuation = /^[.,;:!?)\]}*_]*$/u;

const closingPunctuation = /(?<![.,;:!?)\]}*_])[.,;:!?)\]}*_]+$/u;

const urlFindingTools: ReadonlySet<string> = new Set([
  searchWebToolName,
  readPageToolName,
  runBrowserTaskToolName,
]);

const stringsOf = (value: unknown): readonly string[] => {
  if (Predicate.isString(value)) {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(stringsOf);
  }
  return Predicate.isObject(value)
    ? Object.values(value).flatMap(stringsOf)
    : [];
};

export const urlsInText = (text: string): readonly string[] =>
  text.match(urlPattern) ?? [];

export const foundUrlsOfResults = (
  results: readonly ToolResultOfTurn[]
): readonly string[] =>
  results.flatMap(({ toolName, output }) => {
    if (toolName === readFileToolName) {
      return Option.match(webJobTextIn(output), {
        onNone: () => [],
        onSome: ({ links }) => urlsInText(links),
      });
    }
    return urlFindingTools.has(toolName)
      ? stringsOf(output).flatMap(urlsInText)
      : [];
  });

const isWholeUnlessPunctuation = (url: string, found: string) =>
  found.startsWith(url) && onlyClosingPunctuation.test(found.slice(url.length));

export const isFoundAmong = (url: string, foundUrls: readonly string[]) => {
  const address = pageAddressOf(url);
  return foundUrls.some(
    (found) =>
      isWholeUnlessPunctuation(url, found) ||
      isWholeUnlessPunctuation(address, pageAddressOf(found)) ||
      address === pageAddressOf(found.replace(closingPunctuation, ""))
  );
};
