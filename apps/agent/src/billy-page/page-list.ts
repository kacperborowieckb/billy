import type { PageList } from "@repo/contracts/billy-page";
import { Effect } from "effect";

import { BillyPages } from "./billy-pages.ts";
import type { StoredPage } from "./billy-pages.ts";

const lastUsedAtOf = ({ lastOpenedAt = "", changedAt }: StoredPage) =>
  lastOpenedAt > changedAt ? lastOpenedAt : changedAt;

export const pageList = Effect.fnUntraced(function* pageList() {
  const stored = yield* (yield* BillyPages).list;
  return {
    pages: stored
      .map((page) => ({
        pageId: page.pageId,
        name: page.name,
        lastUsedAt: lastUsedAtOf(page),
      }))
      .toSorted((first, second) =>
        second.lastUsedAt.localeCompare(first.lastUsedAt)
      ),
  } satisfies PageList;
});
