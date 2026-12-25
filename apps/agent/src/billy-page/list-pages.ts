import { withMostWords } from "@repo/contracts/word-search";
import { Effect } from "effect";

import type { BillyPagesCall } from "./billy-pages-input.ts";
import {
  moreFoundNext,
  morePagesNext,
  noPageFoundNext,
} from "./billy-pages-messages.ts";
import { ownAccountsOutputOf } from "./billy-pages-result-sources.ts";
import type { BillyPages } from "./billy-pages.ts";
import { allPagesListLimit, pageListLimit } from "./page-list-limits.ts";
import { listedPageOf } from "./read-stored-page.ts";

type ListRequest = Pick<BillyPagesCall, "all" | "offset" | "words">;

const nextOf = (words: string, reached: number, total: number) => {
  const isSearch = words !== "";
  if (total === 0 && isSearch) {
    return { next: noPageFoundNext };
  }
  if (reached >= total) {
    return {};
  }
  return {
    next: isSearch
      ? moreFoundNext(reached, total)
      : morePagesNext(reached, total),
  };
};

export const listPages = Effect.fnUntraced(function* listPages(
  pages: Pick<BillyPages["Service"], "list" | "ownAccountsBehind">,
  { words = "", offset = 0, all = false }: ListRequest
) {
  const limit = all ? allPagesListLimit : pageListLimit;
  const found = withMostWords(yield* pages.list, words);
  const shown = found.slice(offset, offset + limit);
  const ownAccounts = yield* pages.ownAccountsBehind(
    shown.map(({ pageId }) => pageId)
  );
  return {
    pages: shown.map(listedPageOf),
    total: found.length,
    ...nextOf(words, offset + shown.length, found.length),
    ...ownAccountsOutputOf(ownAccounts),
  };
});
