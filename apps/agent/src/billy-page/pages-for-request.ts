import { wordsOf } from "@repo/contracts/word-search";

import type { ListedPage } from "./billy-pages.ts";

const shortestTellingWord = 3;

const tellingWordsOf = (text: string) =>
  wordsOf(text).filter((word) => word.length >= shortestTellingWord);

const haveOneStart = (first: string, second: string) =>
  first.startsWith(second) || second.startsWith(first);

export const pagesForRequest = (
  pages: readonly ListedPage[],
  request: string
) => {
  const asked = tellingWordsOf(request);
  return pages
    .map((page) => ({
      page,
      sharedWords: tellingWordsOf(page.name).filter((word) =>
        asked.some((other) => haveOneStart(word, other))
      ).length,
    }))
    .toSorted((first, second) => second.sharedWords - first.sharedWords)
    .map(({ page }) => page);
};
