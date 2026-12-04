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
  stubbedServerQuestionOf,
} from "./forget-stub.ts";

export interface TreatedRows {
  readonly rowIds: readonly number[];
  readonly forgottenIds: readonly string[];
}

const inRows = (rowIds: readonly number[]) =>
  sql`rowid IN (SELECT value FROM json_each(${JSON.stringify(rowIds)}))`;

const stubOrNull = (column: string) =>
  sql`${sql.raw(column)} = CASE WHEN ${sql.raw(column)} IS NULL THEN NULL ELSE ${forgottenText} END`;

const deleteRowsOf =
  (store: string) =>
  ({ rowIds }: TreatedRows) =>
    Effect.gen(function* deleteRows() {
      const { database } = yield* AgentStorage;
      yield* database.run(
        sql`DELETE FROM ${sql.raw(store)} WHERE ${inRows(rowIds)}`
      );
    });

const deleteTraceRows = ({ rowIds }: TreatedRows) =>
  Effect.gen(function* deleteTraceRowsEffect() {
    const { database } = yield* AgentStorage;
    yield* database.run(sql`DELETE FROM turn_traces WHERE ${inRows(rowIds)}`);
  });

const deleteRequestParts = ({ rowIds }: TreatedRows) =>
  Effect.gen(function* deleteRequestPartsEffect() {
    const { database } = yield* AgentStorage;
    yield* database.run(
      sql`DELETE FROM trace_request_part_uses WHERE (kind, task, hash) IN (SELECT kind, task, hash FROM trace_request_parts WHERE ${inRows(rowIds)})`
    );
    yield* database.run(
      sql`DELETE FROM trace_request_parts WHERE ${inRows(rowIds)}`
    );
  });

const redactJournal = ({ rowIds, forgottenIds }: TreatedRows) =>
  Effect.gen(function* redactJournalEffect() {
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

const redactConversation = ({ rowIds }: TreatedRows) =>
  Effect.gen(function* redactConversationEffect() {
    const { database } = yield* AgentStorage;
    yield* database.run(
      sql`DELETE FROM conversation_messages WHERE kind = 'summary' AND ${inRows(rowIds)}`
    );
    yield* database.run(
      sql`UPDATE conversation_messages SET message = json_object('role', CASE WHEN json_extract(message, '$.role') = 'user' THEN 'user' ELSE 'assistant' END, 'content', ${forgottenText}) WHERE ${inRows(rowIds)}`
    );
  });

const redactInboxEvents = ({ rowIds }: TreatedRows) =>
  Effect.gen(function* redactInboxEventsEffect() {
    const { database } = yield* AgentStorage;
    yield* database.run(
      sql`UPDATE inbox_events SET ${stubOrNull("text")}, forward_origin = NULL WHERE ${inRows(rowIds)}`
    );
  });

const redactApprovals = ({ rowIds }: TreatedRows) =>
  Effect.gen(function* redactApprovalsEffect() {
    const { database } = yield* AgentStorage;
    yield* database.run(
      sql`UPDATE pending_approvals SET ${stubOrNull("summary")}, ${stubOrNull("short_line")}, ${stubOrNull("owner_summary")}, ${stubOrNull("result")}, ${stubOrNull("reviewer_reason")}, frozen_input = CASE WHEN frozen_input IS NULL OR kind = 'forget_plan' THEN frozen_input ELSE ${stubbedFrozenInput} END, server_answer = CASE WHEN server_answer IS NULL THEN NULL ELSE ${stubbedServerAnswer} END, proposal = CASE WHEN proposal IS NULL THEN NULL ELSE ${stubbedProposal} END WHERE ${inRows(rowIds)}`
    );
    const questions = yield* database.all<{ rowId: number; question: string }>(
      sql`SELECT rowid AS rowId, server_question AS question FROM pending_approvals WHERE server_question IS NOT NULL AND ${inRows(rowIds)}`
    );
    for (const { rowId, question } of questions) {
      yield* database.run(
        sql`UPDATE pending_approvals SET server_question = ${stubbedServerQuestionOf(question)} WHERE rowid = ${rowId}`
      );
    }
  });

const redactActionRuns = ({ rowIds }: TreatedRows) =>
  Effect.gen(function* redactActionRunsEffect() {
    const { database } = yield* AgentStorage;
    yield* database.run(
      sql`UPDATE proposal_action_runs SET ${stubOrNull("result")} WHERE ${inRows(rowIds)}`
    );
  });

type StoreTreatment = (
  rows: TreatedRows
) => Effect.Effect<void, unknown, AgentStorage>;

const specialTreatments: Readonly<Record<string, StoreTreatment>> = {
  journal_entries: redactJournal,
  conversation_messages: redactConversation,
  inbox_events: redactInboxEvents,
  pending_approvals: redactApprovals,
  proposal_action_runs: redactActionRuns,
  turn_traces: deleteTraceRows,
  trace_request_parts: deleteRequestParts,
  notes_fts: () => Effect.void,
};

const treatmentOfStore = (store: string): Treatment | undefined => {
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
