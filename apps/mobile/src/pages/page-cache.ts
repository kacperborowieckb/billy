import {
  LastPageValuesSchema,
  PageListSchema,
} from "@repo/contracts/billy-page";
import type { LastPageValues, PageList } from "@repo/contracts/billy-page";
import type { TranscriptRevision } from "@repo/contracts/transcript";
import { Option, Schema } from "effect";

import type { CacheDatabase } from "../chat/cache-database";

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

export interface PageCache {
  readonly readPage: (pageId: string) => Promise<LastPageValues | null>;
  readonly readList: () => Promise<PageList | null>;
  readonly keepPage: (page: LastPageValues, revision: RevisionAtRead) => void;
  readonly keepList: (list: PageList, revision: RevisionAtRead) => void;
  readonly dropPage: (pageId: string) => void;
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

const dropPagesOutsideList = async (
  transaction: CacheDatabase,
  { pages }: PageList
) => {
  const listed = new Set<string>(pages.map(({ pageId }) => pageId));
  const kept = await transaction.getAllAsync<{ readonly page_id: string }>(
    "SELECT page_id FROM billy_pages"
  );
  await Promise.all(
    kept
      .filter(({ page_id }) => !listed.has(page_id))
      .map(({ page_id }) =>
        transaction.runAsync(
          "DELETE FROM billy_pages WHERE page_id = ?",
          page_id
        )
      )
  );
};

export const pageCacheOf = ({
  read,
  write,
  writeAtRevision,
}: PageCacheAccess): PageCache => ({
  readPage: (pageId) =>
    read(async (database) => {
      const [row] = await database.getAllAsync<{ readonly page: string }>(
        "SELECT page FROM billy_pages WHERE page_id = ?",
        pageId
      );
      return Option.getOrNull(
        Schema.decodeUnknownOption(PageJsonSchema)(row?.page)
      );
    }),
  readList: () =>
    read(async (database) => {
      const [row] = await database.getAllAsync<{ readonly list: string }>(
        "SELECT list FROM billy_page_list"
      );
      return Option.getOrNull(
        Schema.decodeUnknownOption(PageListJsonSchema)(row?.list)
      );
    }),
  keepPage: (page, revision) =>
    writeAtRevision(revision, (transaction) =>
      transaction.runAsync(
        "INSERT INTO billy_pages (page_id, page) VALUES (?, ?) ON CONFLICT (page_id) DO UPDATE SET page = excluded.page",
        page.pageId,
        Schema.encodeSync(PageJsonSchema)(page)
      )
    ),
  keepList: (list, revision) =>
    writeAtRevision(revision, async (transaction) => {
      await transaction.runAsync(
        "INSERT INTO billy_page_list (slot, list) VALUES (?, ?) ON CONFLICT (slot) DO UPDATE SET list = excluded.list",
        listSlot,
        Schema.encodeSync(PageListJsonSchema)(list)
      );
      await dropPagesOutsideList(transaction, list);
    }),
  dropPage: (pageId) =>
    write((transaction) =>
      transaction.runAsync("DELETE FROM billy_pages WHERE page_id = ?", pageId)
    ),
});

const nothingKept = () => Promise.resolve(null);

const keepNothing = () => null;

export const memoryOnlyPageCache: PageCache = {
  readPage: nothingKept,
  readList: nothingKept,
  keepPage: keepNothing,
  keepList: keepNothing,
  dropPage: keepNothing,
};
