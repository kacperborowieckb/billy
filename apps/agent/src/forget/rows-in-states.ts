import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { pendingApprovalStates } from "../personal-agent/storage-values.ts";
import type { PendingApprovalState } from "../personal-agent/storage-values.ts";
import type { ScannedRow } from "./reference-scan.ts";

interface RowsInStates {
  readonly table: "pending_approvals" | "inbox_events";
  readonly idColumn: "pending_approval_id" | "event_id";
  readonly states: readonly string[];
}

const openApprovalStates: readonly PendingApprovalState[] = [
  "draft",
  "pending",
];

export const openApprovals: RowsInStates = {
  table: "pending_approvals",
  idColumn: "pending_approval_id",
  states: openApprovalStates,
};

export const finishedApprovals: RowsInStates = {
  table: "pending_approvals",
  idColumn: "pending_approval_id",
  states: pendingApprovalStates.filter(
    (state) => !openApprovalStates.includes(state)
  ),
};

export const openEvents: RowsInStates = {
  table: "inbox_events",
  idColumn: "event_id",
  states: ["pending"],
};

export const rowIdsInStates = Effect.fnUntraced(function* rowIdsInStates(
  { table, idColumn, states }: RowsInStates,
  rows: readonly ScannedRow[]
) {
  const { database } = yield* AgentStorage;
  const rowIds = rows
    .filter(({ store }) => store === table)
    .map(({ rowId }) => rowId);
  if (rowIds.length === 0) {
    return [];
  }
  const found = yield* database.all<{ id: string }>(
    sql`SELECT ${sql.raw(idColumn)} AS id FROM ${sql.raw(table)} WHERE rowid IN (SELECT value FROM json_each(${JSON.stringify(rowIds)})) AND state IN (SELECT value FROM json_each(${JSON.stringify(states)}))`
  );
  return found.map(({ id }) => id).toSorted();
});
