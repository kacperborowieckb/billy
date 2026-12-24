import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Effect } from "effect";

import type { ScannedRow } from "../forget/reference-scan.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { PageFilePurpose } from "./billy-page-values.ts";

export interface ForgottenByPages {
  readonly recordIds: readonly string[];
  readonly jobIds: readonly string[];
  readonly requestEventIds: readonly string[];
  readonly turnEventIds: readonly string[];
}

export interface PageReach {
  readonly pageIds: readonly string[];
  readonly changedPageIds: readonly string[];
  readonly rewrittenPageIds: readonly string[];
  readonly earlierVersionTurnIds: readonly string[];
  readonly fileIds: readonly string[];
  readonly copyFileIds: readonly string[];
  readonly rows: readonly ScannedRow[];
}

export const noPageReached: PageReach = {
  pageIds: [],
  changedPageIds: [],
  rewrittenPageIds: [],
  earlierVersionTurnIds: [],
  fileIds: [],
  copyFileIds: [],
  rows: [],
};

const setOf = (ids: readonly string[]) =>
  sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`;

const namesOne = (
  version: SQL,
  columns: readonly string[],
  ids: readonly string[]
) =>
  sql`EXISTS (SELECT 1 FROM json_each(${JSON.stringify(ids)}) AS id WHERE ${sql.join(
    columns.map(
      (column) => sql`instr(${version}.${sql.raw(column)}, id.value) > 0`
    ),
    sql` OR `
  )})`;

const madeByOne = (version: SQL, jobIds: readonly string[]) =>
  sql`EXISTS (SELECT 1 FROM json_each(${JSON.stringify(jobIds)}) AS job WHERE substr(${version}.source_event_id, 1, length(job.value) + 1) = job.value || ':')`;

const asksInOne = (version: SQL, eventIds: readonly string[]) =>
  sql`EXISTS (SELECT 1 FROM json_each(${version}.sources) AS source, json_each(source.value, '$.request.messageEventIds') AS asked WHERE asked.value IN ${setOf(eventIds)})`;

const holdsForgotten = (
  version: SQL,
  { recordIds, jobIds, requestEventIds, turnEventIds }: ForgottenByPages
) =>
  sql`(${version}.source_event_id IN ${setOf(turnEventIds)}
    OR ${namesOne(version, ["name", "layout", "sources"], recordIds)}
    OR ${madeByOne(version, jobIds)} OR ${asksInOne(version, requestEventIds)})`;

const goneVersions = (forgotten: ForgottenByPages) =>
  sql`SELECT v.rowid AS row_id, v.page_id, v.version FROM billy_page_versions v
    WHERE ${holdsForgotten(sql`v`, forgotten)}
      OR (v.undone_at IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM billy_page_versions kept WHERE kept.page_id = v.page_id AND kept.undone_at IS NULL
          AND NOT ${holdsForgotten(sql`kept`, forgotten)}))`;

const ofGoneVersionOrRecord = (forgotten: ForgottenByPages) =>
  sql`(held.page_id, held.version) IN (SELECT page_id, version FROM (${goneVersions(forgotten)}))
    OR EXISTS (SELECT 1 FROM json_each(held.record_ids) AS record WHERE record.value IN ${setOf([...forgotten.recordIds, ...forgotten.jobIds, ...forgotten.requestEventIds])})`;

interface PageRow {
  readonly rowId: number;
  readonly pageId: string;
}

interface PageFileRow extends PageRow {
  readonly fileId: string;
  readonly purpose: PageFilePurpose;
}

const uniqueSorted = (ids: readonly string[]) =>
  [...new Set(ids)].toSorted((first, second) => first.localeCompare(second));

const fileIdsOf = (files: readonly PageFileRow[]) =>
  uniqueSorted(files.map(({ fileId }) => fileId));

const rowsIn = (store: string, rows: readonly PageRow[]) =>
  rows.map(({ rowId }): ScannedRow => ({
    store,
    rowId,
    turnEventId: undefined,
  }));

export const pagesReachedBy = Effect.fnUntraced(function* pagesReachedBy(
  forgotten: ForgottenByPages
) {
  const { database } = yield* AgentStorage;
  const rowsOf = (query: SQL) => database.all<PageRow>(query);
  const versions = yield* rowsOf(
    sql`SELECT row_id AS rowId, page_id AS pageId FROM (${goneVersions(forgotten)}) ORDER BY row_id`
  );
  const values = yield* rowsOf(
    sql`SELECT held.rowid AS rowId, held.page_id AS pageId FROM billy_page_values held WHERE ${ofGoneVersionOrRecord(forgotten)} ORDER BY held.rowid`
  );
  const files = yield* database.all<PageFileRow>(
    sql`SELECT held.rowid AS rowId, held.page_id AS pageId, held.file_id AS fileId, held.purpose FROM billy_page_files held WHERE ${ofGoneVersionOrRecord(forgotten)} ORDER BY held.rowid`
  );
  const pages = yield* rowsOf(
    sql`SELECT p.rowid AS rowId, p.page_id AS pageId FROM billy_pages p
      WHERE NOT EXISTS (SELECT 1 FROM billy_page_versions v WHERE v.page_id = p.page_id AND v.rowid NOT IN (SELECT row_id FROM (${goneVersions(forgotten)}))) ORDER BY p.rowid`
  );
  const earlierVersions = yield* database.all<{ readonly eventId: string }>(
    sql`SELECT earlier.source_event_id AS eventId FROM billy_page_versions earlier
      WHERE earlier.version < (SELECT min(gone.version) FROM (${goneVersions(forgotten)}) gone WHERE gone.page_id = earlier.page_id)`
  );
  const pageIds = uniqueSorted(pages.map(({ pageId }) => pageId));
  const reached = uniqueSorted(
    [...versions, ...values, ...files].map(({ pageId }) => pageId)
  );
  return {
    pageIds,
    changedPageIds: reached.filter((pageId) => !pageIds.includes(pageId)),
    rewrittenPageIds: uniqueSorted(versions.map(({ pageId }) => pageId)),
    earlierVersionTurnIds: uniqueSorted(
      earlierVersions.map(({ eventId }) => eventId)
    ),
    fileIds: fileIdsOf(files),
    copyFileIds: fileIdsOf(files.filter(({ purpose }) => purpose === "copy")),
    rows: [
      ...rowsIn("billy_pages", pages),
      ...rowsIn("billy_page_versions", versions),
      ...rowsIn("billy_page_values", values),
      ...rowsIn("billy_page_files", files),
    ],
  } satisfies PageReach;
});

export const namesOfPages = Effect.fnUntraced(function* namesOfPages(
  pageIds: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const rows = yield* database.all<{ name: string }>(
    sql`SELECT v.name AS name FROM billy_pages p JOIN billy_page_versions v ON v.page_id = p.page_id AND v.version = p.version WHERE p.page_id IN ${setOf(pageIds)} ORDER BY p.created_at, p.page_id`
  );
  return rows.map(({ name }) => name);
});

export const settleBillyPagesAfterForget = Effect.fnUntraced(
  function* settleBillyPagesAfterForget() {
    const { database } = yield* AgentStorage;
    yield* database.run(
      sql`DELETE FROM billy_pages WHERE page_id NOT IN (SELECT page_id FROM billy_page_versions)`
    );
    yield* database.run(
      sql`UPDATE billy_pages SET forget_count = forget_count + 1, version = (SELECT max(v.version) FROM billy_page_versions v WHERE v.page_id = billy_pages.page_id AND v.undone_at IS NULL)`
    );
  }
);
