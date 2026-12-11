import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import type { OwnerId } from "../owner-id.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";
import {
  storedScriptRunStates,
  storedScriptStates,
} from "./stored-script-values.ts";

export const storedScripts = sqliteTable(
  "stored_scripts",
  {
    storedScriptId: text("stored_script_id").primaryKey(),
    ownerId: text("owner_id").$type<OwnerId>().notNull(),
    state: text("state", { enum: storedScriptStates }).notNull(),
    version: integer("version").notNull(),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    sourceEventId: text("source_event_id").notNull(),
    createdAt: text("created_at").notNull(),
    scheduleId: text("schedule_id"),
    triggerId: text("trigger_id"),
    forgetCount: integer("forget_count").notNull().default(0),
  },
  (table) => [
    index("stored_scripts_state").on(table.state),
    check(
      "stored_scripts_state_check",
      valueIn(table.state, storedScriptStates)
    ),
    check(
      "stored_scripts_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
  ]
);

export const storedScriptVersions = sqliteTable(
  "stored_script_versions",
  {
    storedScriptId: text("stored_script_id").notNull(),
    version: integer("version").notNull(),
    label: text("label").notNull(),
    goal: text("goal").notNull(),
    script: text("script").notNull(),
    sources: text("sources").notNull(),
    read: text("read"),
    manifest: text("manifest").notNull(),
    rhythm: text("rhythm"),
    dryRunIntents: integer("dry_run_intents").notNull(),
    awaitsLook: integer("awaits_look", { mode: "boolean" })
      .notNull()
      .default(false),
    proposalId: text("proposal_id"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.storedScriptId, table.version] })]
);

export const storedScriptRuns = sqliteTable(
  "stored_script_runs",
  {
    runEventId: text("run_event_id").primaryKey(),
    storedScriptId: text("stored_script_id").notNull(),
    version: integer("version").notNull(),
    state: text("state", { enum: storedScriptRunStates }).notNull(),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    recordIds: text("record_ids").notNull(),
    failureKind: text("failure_kind"),
    startedAt: text("started_at").notNull(),
  },
  (table) => [
    index("stored_script_runs_script").on(table.storedScriptId),
    check(
      "stored_script_runs_state_check",
      valueIn(table.state, storedScriptRunStates)
    ),
    check(
      "stored_script_runs_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
  ]
);
