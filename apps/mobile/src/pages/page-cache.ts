import {
  LastPageValuesSchema,
  PageListSchema,
} from "@repo/contracts/billy-page";
import type { LastPageValues, PageList } from "@repo/contracts/billy-page";
import type { TranscriptRevision } from "@repo/contracts/transcript";
import { Option, Schema } from "effect";

import type { CacheDatabase } from "../chat/cache-database";
import { withoutUpdateState } from "./page-update.ts";

export const createPageTables = `
CREATE TABLE IF NOT EXISTS billy_pages (
  page_id TEXT PRIMARY KEY NOT NULL,
  page TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS billy_page_list (
  slot INTEGER PRIMARY KEY NOT NULL,
  list TEXT NOT NULL
);
`;

export const deletePageRows =
  "DELETE FROM billy_pages; DELETE FROM billy_page_list;";

const listSlot = 0;

const PageJsonSchema = Schema.fromJsonString(LastPageValuesSchema);

const PageListJsonSchema = Schema.fromJsonString(PageListSchema);

export type RevisionAtRead = TranscriptRevision | undefined;

export interface PageAsk {
  readonly revision: RevisionAtRead;
  readonly order: number;
}

export interface PageCache {
  readonly nextOrder: () => number;
  readonly readPage: (pageId: string) => Promise<LastPageValues | null>;
  readonly readList: () => Promise<PageList | null>;
  readonly keepPage: (page: LastPageValues, ask: PageAsk) => void;
  readonly keepList: (list: PageList, ask: PageAsk) => void;
  readonly dropPage: (pageId: string, order: number) => void;
}

export interface PageCacheAccess {
  readonly read: <Value>(
    task: (database: CacheDatabase) => Promise<Value>
  ) => Promise<Value | null>;
  readonly write: (
    task: (transaction: CacheDatabase) => Promise<unknown>
  ) => void;
  readonly writeAtRevision: (
    revision: RevisionAtRead,
    task: (transaction: CacheDatabase) => Promise<unknown>
  ) => void;
}

const dropPages = async (
  transaction: CacheDatabase,
  isDropped: (pageId: string) => boolean
) => {
  const kept = await transaction.getAllAsync<{ readonly page_id: string }>(
    "SELECT page_id FROM billy_pages"
  );
  await Promise.all(
    kept
      .filter(({ page_id }) => isDropped(page_id))
      .map(({ page_id }) =>
        transaction.runAsync(
          "DELETE FROM billy_pages WHERE page_id = ?",
          page_id
        )
      )
  );
};

const storedPage = async (database: CacheDatabase, pageId: string) => {
  const [row] = await database.getAllAsync<{ readonly page: string }>(
    "SELECT page FROM billy_pages WHERE page_id = ?",
    pageId
  );
  return Option.getOrNull(
    Schema.decodeUnknownOption(PageJsonSchema)(row?.page)
  );
};

const withNewestValues = (
  page: LastPageValues,
  stored: LastPageValues
): LastPageValues => ({
  ...page,
  drawing: {
    ...page.drawing,
    sources: Object.fromEntries(
      Object.entries(page.drawing.sources).map(([name, source]) => {
        const kept = stored.drawing.sources[name];
        return [
          name,
          kept !== undefined && kept.readAt > source.readAt ? kept : source,
        ];
      })
    ),
  },
});

const askOrder = () => {
  let last = 0;
  let newestList = { order: 0, listed: new Set<string>() };
  const newestOfPage = new Map<string, number>();
  const orderOfPage = (pageId: string) =>
    Math.max(
      newestOfPage.get(pageId) ?? 0,
      newestList.listed.has(pageId) ? 0 : newestList.order
    );
  return {
    next: () => {
      last += 1;
      return last;
    },
    isLate: (pageId: string, order: number) => order < orderOfPage(pageId),
    isLateList: (order: number) => order < newestList.order,
    settle: (pageId: string, order: number) => {
      newestOfPage.set(pageId, Math.max(order, newestOfPage.get(pageId) ?? 0));
    },
    settleList: ({ pages }: PageList, order: number) => {
      newestList = {
        order,
        listed: new Set(pages.map(({ pageId }) => pageId)),
      };
    },
    isOutsideList: (pageId: string) =>
      !newestList.listed.has(pageId) &&
      (newestOfPage.get(pageId) ?? 0) <= newestList.order,
  };
};

export const pageCacheOf = (access: PageCacheAccess): PageCache => {
  const { read, write, writeAtRevision } = access;
  const asks = askOrder();
  return {
    nextOrder: asks.next,
    readPage: (pageId) => read((database) => storedPage(database, pageId)),
    readList: () =>
      read(async (database) => {
        const [row] = await database.getAllAsync<{ readonly list: string }>(
          "SELECT list FROM billy_page_list"
        );
        return Option.getOrNull(
          Schema.decodeUnknownOption(PageListJsonSchema)(row?.list)
        );
      }),
    keepPage: (page, { revision, order }) =>
      writeAtRevision(revision, async (transaction) => {
        const { pageId, version } = page;
        const stored = await storedPage(transaction, pageId);
        const isSameVersion = stored?.version === version;
        if (asks.isLate(pageId, order) && !isSameVersion) {
          return;
        }
        asks.settle(pageId, order);
        await transaction.runAsync(
          "INSERT INTO billy_pages (page_id, page) VALUES (?, ?) ON CONFLICT (page_id) DO UPDATE SET page = excluded.page",
          pageId,
          Schema.encodeSync(PageJsonSchema)(
            withoutUpdateState(
              stored !== null && isSameVersion
                ? withNewestValues(page, stored)
                : page
            )
          )
        );
      }),
    keepList: (list, { revision, order }) =>
      writeAtRevision(revision, async (transaction) => {
        if (asks.isLateList(order)) {
          return;
        }
        asks.settleList(list, order);
        await transaction.runAsync(
          "INSERT INTO billy_page_list (slot, list) VALUES (?, ?) ON CONFLICT (slot) DO UPDATE SET list = excluded.list",
          listSlot,
          Schema.encodeSync(PageListJsonSchema)(list)
        );
        await dropPages(transaction, asks.isOutsideList);
      }),
    dropPage: (pageId, order) =>
      write(async (transaction) => {
        if (asks.isLate(pageId, order)) {
          return;
        }
        asks.settle(pageId, order);
        await transaction.runAsync(
          "DELETE FROM billy_pages WHERE page_id = ?",
          pageId
        );
      }),
  };
};

const nothingKept = () => Promise.resolve(null);

const keepNothing = () => null;

export const memoryOnlyPageCache: PageCache = {
  nextOrder: () => 0,
  readPage: nothingKept,
  readList: nothingKept,
  keepPage: keepNothing,
  keepList: keepNothing,
  dropPage: keepNothing,
};
