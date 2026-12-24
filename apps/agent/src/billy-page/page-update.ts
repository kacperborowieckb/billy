import { and, eq, sql } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  billyPageFiles,
  billyPages,
  billyPageValues,
} from "./billy-page-schema.ts";
import type { PageFilePurpose } from "./billy-page-values.ts";
import { valueColumnsOf } from "./page-value.ts";
import type { PageValue } from "./page-value.ts";

type Database = AgentStorage["Service"]["database"];

export interface PageVersion {
  readonly pageId: string;
  readonly version: number;
}

export interface PageUpdate extends PageVersion {
  readonly value: PageValue;
  readonly cardFileId?: string;
}

export const writePageValue = (
  database: Database,
  { pageId, version }: PageVersion,
  value: PageValue
) => {
  const columns = valueColumnsOf(value);
  return database
    .insert(billyPageValues)
    .values({ pageId, version, source: value.source, ...columns })
    .onConflictDoUpdate({
      target: [
        billyPageValues.pageId,
        billyPageValues.version,
        billyPageValues.source,
      ],
      set: columns,
      setWhere: sql`${billyPageValues.readAt} <= excluded.read_at`,
    });
};

const filesOf = ({ pageId, version }: PageVersion, purpose: PageFilePurpose) =>
  and(
    eq(billyPageFiles.pageId, pageId),
    eq(billyPageFiles.version, version),
    eq(billyPageFiles.purpose, purpose)
  );

const showCardOf = Effect.fnUntraced(function* showCardOf(
  database: Database,
  { cardFileId, ...page }: PageUpdate
) {
  const withPurpose = (purpose: PageFilePurpose) =>
    database.update(billyPageFiles).set({ purpose });
  yield* withPurpose("not_shown").where(filesOf(page, "card"));
  if (cardFileId !== undefined) {
    yield* withPurpose("card").where(
      and(filesOf(page, "not_shown"), eq(billyPageFiles.fileId, cardFileId))
    );
  }
});

export const applyPageUpdate = Effect.fnUntraced(function* applyPageUpdate(
  database: Database,
  update: PageUpdate,
  recordIds: readonly string[]
) {
  const { pageId, version, value } = update;
  const [page] = yield* database
    .select({ version: billyPages.version })
    .from(billyPages)
    .where(eq(billyPages.pageId, pageId));
  if (page?.version !== version) {
    return;
  }
  yield* writePageValue(database, update, {
    ...value,
    recordIds: [...new Set([...value.recordIds, ...recordIds])],
  });
  yield* showCardOf(database, update);
});
