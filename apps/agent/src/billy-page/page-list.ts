import type { PageList } from "@repo/contracts/billy-page";
import { Effect } from "effect";

import { BillyPages } from "./billy-pages.ts";

export const pageList = Effect.fnUntraced(function* pageList() {
  const pages = yield* (yield* BillyPages).list;
  return {
    pages: pages.map(({ pageId, name, lastUsedAt }) => ({
      pageId,
      name,
      lastUsedAt,
    })),
  } satisfies PageList;
});
