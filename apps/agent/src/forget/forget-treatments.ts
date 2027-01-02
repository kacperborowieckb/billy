import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { Treatment } from "../storage-manifest/storage-entry.ts";
import { storageManifest } from "../storage-manifest/storage-manifest.ts";
import {
  forgottenText,
  stubbedFrozenInput,
  stubbedJournalRecord,
  stubbedProposal,
  stubbedServerAnswer,
  stubbedServerQuestion,
} from "./forget-stub.ts";
import { forgottenStoredMessageOf } from "./forgotten-message.ts";

export interface TreatedRows {
  readonly rowIds: readonly number[];
  readonly forgottenIds: readonly string[];
}

const inRows = (rowIds: readonly number[]) =>
  sql`rowid IN (SELECT value FROM json_each(${JSON.stringify(rowIds)}))`;

const stubOrNull = (column: string) =>
  sql`${sql.raw(column)} = CASE WHEN ${sql.raw(column)} IS NULL THEN NULL ELSE ${forgottenText} END`;

const replacedIdColumn = (column: string, forgottenIds: readonly string[]) =>
  sql`${sql.raw(column)} = CASE WHEN ${sql.raw(column)} IN (SELECT value FROM json_each(${JSON.stringify(forgottenIds)})) THEN 'forgotten-' || event_id ELSE ${sql.raw(column)} END`;

const deleteRowsOf = (store: string) =>
  Effect.fnUntraced(function* deleteRows({ rowIds }: TreatedRows) {
    const { database } = yield* AgentStorage;
    yield* database.run(
      sql`DELETE FROM ${sql.raw(store)} WHERE ${inRows(rowIds)}`
    );
  });

const deleteTraceRows = Effect.fnUntraced(function* deleteTraceRowsEffect({
  rowIds,
}: TreatedRows) {
  const { database } = yield* AgentStorage;
  yield* database.run(
    sql`DELETE FROM feedback WHERE EXISTS (SELECT 1 FROM json_each(feedback.event_ids) AS attached JOIN turn_traces ON turn_traces.event_id = attached.value WHERE turn_traces.${inRows(rowIds)})`
  );
  yield* database.run(sql`DELETE FROM turn_traces WHERE ${inRows(rowIds)}`);
});

const removeRequestPartContent = Effect.fnUntraced(
  function* removeRequestPartContentEffect({ rowIds }: TreatedRows) {
    const { database } = yield* AgentStorage;
    yield* database.run(
      sql`UPDATE trace_request_parts SET content = ${forgottenText}, removed_by_forget = 1 WHERE ${inRows(rowIds)}`
    );
    yield* database.run(
      sql`UPDATE trace_step_responses SET messages = ${forgottenText}, removed_by_forget = 1 WHERE trace_sequence IN (SELECT u.trace_sequence FROM trace_request_part_uses u JOIN trace_request_parts p ON p.kind = u.kind AND p.task = u.task AND p.hash = u.hash WHERE p.rowid IN (SELECT value FROM json_each(${JSON.stringify(rowIds)})))`
    );
  }
);

const redactJournal = Effect.fnUntraced(function* redactJournalEffect({
  rowIds,
  forgottenIds,
}: TreatedRows) {
  const { database } = yield* AgentStorage;
  const rows = yield* database.all<{ rowId: number; record: string }>(
    sql`SELECT rowid AS rowId, record FROM journal_entries WHERE ${inRows(rowIds)}`
  );
  for (const { rowId, record } of rows) {
    yield* database.run(
      sql`UPDATE journal_entries SET record = ${stubbedJournalRecord(record, forgottenIds)} WHERE rowid = ${rowId}`
    );
  }
});

const redactMessagesOf = (store: "conversation_messages" | "turn_progress") =>
  Effect.fnUntraced(function* redactMessages({ rowIds }: TreatedRows) {
    const { database } = yield* AgentStorage;
    const rows = yield* database.all<{ rowId: number; message: string }>(
      sql`SELECT rowid AS rowId, message FROM ${sql.raw(store)} WHERE ${inRows(rowIds)}`
    );
    for (const { rowId, message } of rows) {
      yield* database.run(
        sql`UPDATE ${sql.raw(store)} SET message = ${forgottenStoredMessageOf(message)} WHERE rowid = ${rowId}`
      );
    }
  });

const redactInboxEvents = Effect.fnUntraced(function* redactInboxEventsEffect({
  rowIds,
  forgottenIds,
}: TreatedRows) {
  const { database } = yield* AgentStorage;
  yield* database.run(
    sql`UPDATE inbox_events SET ${stubOrNull("text")}, forward_origin = NULL, fire_id = CASE WHEN EXISTS (SELECT 1 FROM json_each(${JSON.stringify(forgottenIds)}) AS id WHERE instr(inbox_events.fire_id, id.value) > 0) THEN 'forgotten-' || event_id ELSE fire_id END, ${replacedIdColumn("schedule_id", forgottenIds)}, ${replacedIdColumn("pending_approval_id", forgottenIds)} WHERE ${inRows(rowIds)}`
  );
});

const recordIdsWithout = (
  store: "pending_approvals" | "trigger_fires",
  forgottenIds: readonly string[]
) =>
  sql`(SELECT json_group_array(value) FROM json_each(${sql.raw(store)}.record_ids) WHERE value NOT IN (SELECT value FROM json_each(${JSON.stringify(forgottenIds)})))`;

const redactApprovals = Effect.fnUntraced(function* redactApprovalsEffect({
  rowIds,
  forgottenIds,
}: TreatedRows) {
  const { database } = yield* AgentStorage;
  yield* database.run(
    sql`UPDATE pending_approvals SET ${stubOrNull("summary")}, ${stubOrNull("short_line")}, ${stubOrNull("owner_summary")}, ${stubOrNull("owner_details")}, ${stubOrNull("result")}, ${stubOrNull("reviewer_reason")}, record_ids = ${recordIdsWithout("pending_approvals", forgottenIds)}, target_fingerprint = NULL, grant_target = NULL, grant_bounds = NULL, frozen_input = CASE WHEN frozen_input IS NULL OR kind = 'forget_plan' THEN frozen_input ELSE ${stubbedFrozenInput} END, server_answer = CASE WHEN server_answer IS NULL THEN NULL ELSE ${stubbedServerAnswer} END, proposal = CASE WHEN proposal IS NULL THEN NULL ELSE ${stubbedProposal} END, server_question = CASE WHEN server_question IS NULL THEN NULL ELSE ${stubbedServerQuestion} END WHERE ${inRows(rowIds)}`
  );
});

const redactActionRuns = Effect.fnUntraced(function* redactActionRunsEffect({
  rowIds,
}: TreatedRows) {
  const { database } = yield* AgentStorage;
  yield* database.run(
    sql`UPDATE proposal_action_runs SET ${stubOrNull("result")} WHERE ${inRows(rowIds)}`
  );
});

const redactQueryMisses = Effect.fnUntraced(function* redactQueryMissesEffect({
  rowIds,
}: TreatedRows) {
  const { database } = yield* AgentStorage;
  yield* database.run(
    sql`UPDATE query_misses SET tracker_id = NULL WHERE ${inRows(rowIds)}`
  );
});

const redactTriggerFires = Effect.fnUntraced(
  function* redactTriggerFiresEffect({ rowIds, forgottenIds }: TreatedRows) {
    const { database } = yield* AgentStorage;
    const forgotten = sql`(SELECT value FROM json_each(${JSON.stringify(forgottenIds)}))`;
    yield* database.run(
      sql`DELETE FROM trigger_fires WHERE trigger_id IN ${forgotten} AND ${inRows(rowIds)}`
    );
    yield* database.run(
      sql`UPDATE trigger_fires SET fire_key = ${forgottenText}, match_values = '{}', record_ids = ${recordIdsWithout("trigger_fires", forgottenIds)} WHERE ${inRows(rowIds)}`
    );
  }
);

type StoreTreatment = (
  rows: TreatedRows
) => Effect.Effect<void, unknown, AgentStorage>;

const specialTreatments: Readonly<Record<string, StoreTreatment>> = {
  journal_entries: redactJournal,
  conversation_messages: redactMessagesOf("conversation_messages"),
  turn_progress: redactMessagesOf("turn_progress"),
  inbox_events: redactInboxEvents,
  pending_approvals: redactApprovals,
  proposal_action_runs: redactActionRuns,
  query_misses: redactQueryMisses,
  trigger_fires: redactTriggerFires,
  turn_traces: deleteTraceRows,
  trace_request_parts: removeRequestPartContent,
  notes_fts: () => Effect.void,
  files_fts: () => Effect.void,
};

export const treatmentOfStore = (store: string): Treatment | undefined => {
  const entry = storageManifest.find(
    ({ store: candidate }) =>
      candidate.kind === "table" &&
      candidate.database === "personal-agent" &&
      candidate.name === store
  );
  if (entry === undefined) {
    return undefined;
  }
  const { treatment, thenRow } = entry.forget;
  return treatment === "cancel" ? thenRow : treatment;
};

export const treatmentFor = (store: string) => {
  const treatment = treatmentOfStore(store);
  const special = specialTreatments[store];
  if (treatment === undefined || treatment === "keep") {
    return;
  }
  if (special === undefined && treatment !== "delete") {
    return;
  }
  return {
    treatment,
    apply: special ?? deleteRowsOf(store),
  };
};

export const storesWithoutTreatment = storageManifest.flatMap(
  ({ store, forget }) =>
    store.kind === "table" &&
    store.database === "personal-agent" &&
    forget.treatment !== "keep" &&
    forget.findBy.length > 0 &&
    treatmentFor(store.name) === undefined
      ? [store.name]
      : []
);

const deleteOrder = ["schedule_open_loops", "note_links", "schedules", "notes"];

const rankOf = (store: string) => {
  const index = deleteOrder.indexOf(store);
  return index === -1 ? deleteOrder.length : index;
};

export const applyOrderOf = (stores: readonly string[]) =>
  stores.toSorted((first, second) => rankOf(first) - rankOf(second));
