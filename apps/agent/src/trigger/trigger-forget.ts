import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { triggerCheckEventPrefix } from "./trigger-values.ts";

const listOf = (values: readonly (string | number)[]) =>
  sql`(SELECT value FROM json_each(${JSON.stringify(values)}))`;

const namingColumns = [
  "label",
  "when_line",
  "goal",
  "script",
  "sources",
  "read",
] as const;

const actionNamingColumns = ["label", "goal", "script", "manifest"] as const;

export const triggerIdsNaming = Effect.fnUntraced(function* triggerIdsNaming(
  ids: readonly string[]
) {
  const { database } = yield* AgentStorage;
  if (ids.length === 0) {
    return [];
  }
  const namesOne = sql.join(
    namingColumns.map(
      (column) => sql`instr(v.${sql.raw(column)}, id.value) > 0`
    ),
    sql` OR `
  );
  const actionNamesOne = sql.join(
    actionNamingColumns.map(
      (column) => sql`instr(sv.${sql.raw(column)}, id.value) > 0`
    ),
    sql` OR `
  );
  const rows = yield* database.all<{ id: string }>(
    sql`SELECT t.trigger_id AS id FROM triggers t JOIN trigger_versions v ON v.trigger_id = t.trigger_id AND v.version = t.version
      LEFT JOIN stored_script_versions sv ON sv.stored_script_id = v.stored_script_id AND sv.version = v.stored_script_version
      WHERE EXISTS (SELECT 1 FROM json_each(${JSON.stringify(ids)}) AS id WHERE t.goal_plan_id = id.value OR ${namesOne} OR (sv.stored_script_id IS NOT NULL AND (${actionNamesOne})))`
  );
  return rows.map(({ id }) => id);
});

export const proposalIdsOfWatches = Effect.fnUntraced(
  function* proposalIdsOfWatches(triggerIds: readonly string[]) {
    const { database } = yield* AgentStorage;
    const rows = yield* database.all<{ id: string }>(
      sql`SELECT p.pending_approval_id AS id FROM pending_approvals p JOIN inbox_events i ON i.event_id = p.turn_event_id
        WHERE EXISTS (SELECT 1 FROM json_each(${JSON.stringify(triggerIds)}) AS id WHERE instr(i.fire_id, id.value) > 0)`
    );
    return rows.map(({ id }) => id);
  }
);

export const waitingFireEventIdsOf = Effect.fnUntraced(
  function* waitingFireEventIdsOf(fireRowIds: readonly number[]) {
    const { database } = yield* AgentStorage;
    const rows = yield* database.all<{ id: string }>(
      sql`SELECT i.event_id AS id FROM inbox_events i JOIN trigger_fires f ON f.fire_id = i.fire_id
        WHERE i.state = 'pending' AND f.rowid IN ${listOf(fireRowIds)}`
    );
    return rows.map(({ id }) => id);
  }
);

export const releaseCancelledFires = Effect.fnUntraced(
  function* releaseCancelledFires(eventIds: readonly string[]) {
    const { database } = yield* AgentStorage;
    const cancelled = sql`SELECT f.trigger_id, f.fire_key FROM trigger_fires f JOIN inbox_events i ON i.fire_id = f.fire_id WHERE i.event_id IN ${listOf(eventIds)}`;
    yield* database.run(
      sql`UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND trigger_id IN (SELECT trigger_id FROM (${cancelled}))`
    );
    yield* database.run(
      sql`DELETE FROM trigger_fire_keys WHERE (trigger_id, fire_key) IN (${cancelled})`
    );
  }
);

const deleteCheckTraces = Effect.fnUntraced(function* deleteCheckTraces(
  forgottenIds: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const named = sql`event_id GLOB ${`${triggerCheckEventPrefix}*`} AND EXISTS (SELECT 1 FROM json_each(${JSON.stringify(forgottenIds)}) AS id WHERE instr(turn_traces.record, id.value) > 0)`;
  const [counted] = yield* database.all<{ total: number }>(
    sql`SELECT count(*) AS total FROM turn_traces WHERE ${named}`
  );
  yield* database.run(sql`DELETE FROM turn_traces WHERE ${named}`);
  return counted?.total ?? 0;
});

export interface ForgottenRecords {
  readonly routineIds: readonly string[];
  readonly triggerIds: readonly string[];
  readonly noteIds: readonly string[];
  readonly fileIds: readonly string[];
  readonly trackerEntryIds: readonly string[];
}

const renewWatchesAfterForget = Effect.fnUntraced(
  function* renewWatchesAfterForget({
    noteIds,
    fileIds,
    trackerEntryIds,
  }: ForgottenRecords) {
    const { database } = yield* AgentStorage;
    yield* database.run(
      sql`UPDATE triggers SET forget_count = forget_count + 1`
    );
    const readForgotten = sql`(watches_notes = 1 AND ${noteIds.length > 0 ? 1 : 0}) OR (watches_file_extracts = 1 AND ${fileIds.length > 0 ? 1 : 0}) OR (watched_tracker_ids <> '[]' AND ${trackerEntryIds.length > 0 ? 1 : 0})`;
    const affected = sql`(SELECT trigger_id FROM triggers WHERE ${readForgotten})`;
    yield* database.run(
      sql`UPDATE trigger_versions SET dry_run_matches = '[]' WHERE trigger_id IN ${affected}`
    );
    yield* database.run(
      sql`DELETE FROM trigger_fire_keys WHERE trigger_id IN (SELECT trigger_id FROM triggers WHERE state <> 'active' AND (${readForgotten}))`
    );
    yield* database.run(
      sql`UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND (${readForgotten})`
    );
  }
);

export const settleWatchesAfterForget = Effect.fnUntraced(
  function* settleWatchesAfterForget(forgotten: ForgottenRecords) {
    const rows = yield* deleteCheckTraces([
      ...forgotten.noteIds,
      ...forgotten.routineIds,
      ...forgotten.fileIds,
      ...forgotten.trackerEntryIds,
      ...forgotten.triggerIds,
    ]);
    yield* renewWatchesAfterForget(forgotten);
    return rows > 0
      ? [{ store: "turn_traces", treatment: "delete", rows }]
      : [];
  }
);
