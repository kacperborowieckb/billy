import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";

export interface PickedIds {
  readonly noteIds: readonly string[];
  readonly profileEntryIds: readonly string[];
  readonly contactDetailIds: readonly string[];
  readonly scheduleIds: readonly string[];
  readonly fileIds: readonly string[];
  readonly pageIds: readonly string[];
  readonly pageFileIds: readonly string[];
}

const pickedStores = (picked: PickedIds) => [
  { store: "notes", column: "note_id", ids: picked.noteIds },
  {
    store: "profile_entries",
    column: "entry_id",
    ids: picked.profileEntryIds,
  },
  {
    store: "contact_details",
    column: "detail_id",
    ids: picked.contactDetailIds,
  },
  { store: "schedules", column: "schedule_id", ids: picked.scheduleIds },
  {
    store: "files",
    column: "file_id",
    ids: [...picked.fileIds, ...picked.pageFileIds],
  },
  { store: "file_text_reads", column: "file_id", ids: picked.fileIds },
  { store: "billy_pages", column: "page_id", ids: picked.pageIds },
];

export const keepOnlyPickedRows = Effect.fnUntraced(
  function* keepOnlyPickedRows(
    byStore: Map<string, Set<number>>,
    picked: PickedIds
  ) {
    const { database } = yield* AgentStorage;
    for (const { store, column, ids } of pickedStores(picked)) {
      const found = byStore.get(store);
      if (found !== undefined) {
        const kept = yield* database.all<{ rowId: number }>(
          sql`SELECT rowid AS rowId FROM ${sql.raw(store)} WHERE ${sql.raw(column)} IN (SELECT value FROM json_each(${JSON.stringify(ids)})) AND rowid IN (SELECT value FROM json_each(${JSON.stringify([...found])}))`
        );
        byStore.set(store, new Set(kept.map(({ rowId }) => rowId)));
      }
    }
  }
);
