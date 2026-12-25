import { Effect } from "effect";

import { forModelOf } from "../code-mode/script-taint.ts";
import { ownAccountsOutputOf } from "./billy-pages-result-sources.ts";
import type { ListedPage, StoredPage } from "./billy-pages.ts";
import type { MakePageServices } from "./make-page.ts";
import { connectionsReadBy, shownDeclarationOf } from "./page-source.ts";
import { recordIdsOfParts, taintOfParts, textForModel } from "./page-taint.ts";
import type { PageValue } from "./page-value.ts";

type ReadPageServices = Pick<MakePageServices, "pages" | "recordReads">;

export const listedPageOf = (
  page: Omit<ListedPage, "lastOpenedAt" | "lastUsedAt"> & {
    readonly lastOpenedAt: string | null | undefined;
  }
) => ({
  pageId: page.pageId,
  name: textForModel(page.name, page),
  version: page.version,
  changedAt: page.changedAt,
  lastOpenedAt: page.lastOpenedAt ?? null,
});

export const ownAccountsOf = (
  { sources }: Pick<StoredPage, "sources">,
  values: readonly PageValue[]
) =>
  ownAccountsOutputOf([
    ...connectionsReadBy(sources),
    ...values.flatMap(({ ownAccounts }) => ownAccounts),
  ]);

export const readStoredPage = Effect.fnUntraced(function* readStoredPage(
  services: ReadPageServices,
  page: StoredPage,
  eventId: string
) {
  const values = yield* services.pages.lastValuesOf(page);
  yield* services.recordReads(
    [page.pageId, ...recordIdsOfParts(values)],
    eventId
  );
  const content = {
    layout: page.layout,
    sources: page.sources.map(shownDeclarationOf),
    lastValues: values.map(({ source, data, readAt }) => ({
      source,
      data,
      readAt,
    })),
  };
  return {
    ...listedPageOf(page),
    page: forModelOf(content, taintOfParts([page, ...values])),
    ...ownAccountsOf(page, values),
  };
});
