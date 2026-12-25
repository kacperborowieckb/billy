import {
  distanceSource,
  makePageCard,
  ownerWithRuns,
  pageInput,
} from "./billy-page-flow.ts";
import { sqlIn } from "./routine-flow.ts";

const copyColumns = {
  billy_pages:
    "owner_id, version, created_at, last_opened_at, NULL, forget_count, last_version, deleted_at",
  billy_page_versions:
    "version, ?, locale, layout, sources, 'untrusted', read_untrusted_file_text, source_event_id, created_at, undone_at",
} as const;

export const copyPage = async (
  ownerId: string,
  fromId: string,
  name: string
) => {
  const pageId = crypto.randomUUID();
  await sqlIn(
    ownerId,
    `INSERT INTO billy_pages (page_id, owner_id, version, created_at, last_opened_at, card_event_id, forget_count, last_version, deleted_at) SELECT ?, ${copyColumns.billy_pages} FROM billy_pages WHERE page_id = ?`,
    pageId,
    fromId
  );
  await sqlIn(
    ownerId,
    `INSERT INTO billy_page_versions (page_id, version, name, locale, layout, sources, trust_level, read_untrusted_file_text, source_event_id, created_at, undone_at) SELECT ?, ${copyColumns.billy_page_versions} FROM billy_page_versions WHERE page_id = ?`,
    pageId,
    name,
    fromId
  );
  return pageId;
};

export const ownerWithPages = async (
  userId: number,
  namesOfOthers: readonly string[]
) => {
  const { ownerId, runId } = await ownerWithRuns(userId);
  const heartId = await makePageCard(userId, {
    ...pageInput([distanceSource(runId)]),
    name: "Heart",
  });
  const otherIds = await Promise.all(
    namesOfOthers.map((name) => copyPage(ownerId, heartId, name))
  );
  return { userId, ownerId, heartId, otherIds };
};

export const shownIdsOf = async (ownerId: string) => {
  const rows = await sqlIn<{ page_id: string }>(
    ownerId,
    "SELECT page_id FROM billy_pages WHERE deleted_at IS NULL"
  );
  return rows.map(({ page_id }) => page_id).toSorted();
};
