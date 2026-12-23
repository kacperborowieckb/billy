import {
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";
import {
  runOutcomes,
  workLogEntryKinds,
  workLogSubjectKinds,
} from "./work-log-values.ts";

const idList = (name: string) =>
  text(name, { mode: "json" }).$type<readonly string[]>().notNull();

export const workLogEntries = sqliteTable(
  "work_log_entries",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    entryId: text("entry_id").notNull().unique(),
    subjectKind: text("subject_kind", { enum: workLogSubjectKinds }).notNull(),
    subjectId: text("subject_id").notNull(),
    runId: text("run_id").notNull(),
    jobId: text("job_id"),
    eventId: text("event_id").notNull(),
    kind: text("kind", { enum: workLogEntryKinds }).notNull(),
    outcome: text("outcome", { enum: runOutcomes }),
    text: text("text"),
    findingKey: text("finding_key"),
    isNew: integer("is_new", { mode: "boolean" }),
    costUsd: real("cost_usd"),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    sourceConnections: idList("source_connections"),
    ownAccountsRead: idList("own_accounts_read"),
    gotUntrustedFileText: integer("got_untrusted_file_text", {
      mode: "boolean",
    }).notNull(),
    mayHoldPrivateText: integer("may_hold_private_text", {
      mode: "boolean",
    }).notNull(),
    knowsPrivateText: integer("knows_private_text", {
      mode: "boolean",
    }).notNull(),
    recordIds: idList("record_ids"),
    recordedAt: text("recorded_at").notNull(),
    correctedAt: text("corrected_at"),
  },
  (table) => [
    index("work_log_entries_subject").on(table.subjectId, table.sequence),
    index("work_log_entries_finding").on(table.subjectId, table.findingKey),
    index("work_log_entries_run").on(table.runId),
    check(
      "work_log_entries_subject_kind_check",
      valueIn(table.subjectKind, workLogSubjectKinds)
    ),
    check(
      "work_log_entries_kind_check",
      valueIn(table.kind, workLogEntryKinds)
    ),
    check(
      "work_log_entries_outcome_check",
      valueIn(table.outcome, runOutcomes)
    ),
    check(
      "work_log_entries_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
  ]
);
