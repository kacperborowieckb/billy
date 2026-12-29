import { Option, Predicate } from "effect";

import { runBrowserTaskToolName } from "../browser-task/browser-task-names.ts";
import { filesOperationKey } from "../file/file-tool-names.ts";
import { webJobTextIn } from "../file/web-job-text.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { pageAddressOf } from "../page-read/page-url.ts";
import { callKeyOf } from "../run-tools/call-names.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import type { ToolResultOfTurn } from "./source-connections.ts";

const urlPattern = /https?:\/\/[^\s<>"'`]+/giu;

const closingMark = String.raw`[.,;:!?)\]}*_]`;

const onlyClosingMarks = new RegExp(`^${closingMark}*$`, "u");

const closingMarksAtEnd = new RegExp(
  `(?<!${closingMark})${closingMark}+$`,
  "u"
);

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
  results.flatMap(({ toolName, input, output }) => {
    if (callKeyOf({ toolName, input }) === filesOperationKey("read")) {
      return Option.match(webJobTextIn(output), {
        onNone: () => [],
        onSome: ({ links }) => urlsInText(links),
      });
    }
    return urlFindingTools.has(toolName)
      ? stringsOf(output).flatMap(urlsInText)
      : [];
  });

const isEqualUpToClosingMarks = (url: string, found: string) =>
  found.startsWith(url) && onlyClosingMarks.test(found.slice(url.length));

const addressWithoutClosingMarks = (found: string) =>
  pageAddressOf(found.replace(closingMarksAtEnd, ""));

export const isFoundAmong = (url: string, foundUrls: readonly string[]) => {
  const address = pageAddressOf(url);
  return foundUrls.some(
    (found) =>
      isEqualUpToClosingMarks(url, found) ||
      isEqualUpToClosingMarks(address, pageAddressOf(found)) ||
      address === addressWithoutClosingMarks(found)
  );
};
