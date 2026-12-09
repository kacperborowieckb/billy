import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";
import { queryMissKinds } from "./query-miss-kinds.ts";
import {
  entryOrigins,
  recordStates,
  routineOrigins,
  routineStates,
} from "./routine-values.ts";

export const routines = sqliteTable(
  "routines",
  {
    routineId: text("routine_id").primaryKey(),
    name: text("name").notNull(),
    state: text("state", { enum: routineStates }).notNull(),
    heldUntil: text("held_until"),
    currentVersion: integer("current_version").notNull(),
    origin: text("origin", { enum: routineOrigins }).notNull(),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    sourceEventId: text("source_event_id").notNull(),
    createdAt: text("created_at").notNull(),
    changedAt: text("changed_at").notNull(),
  },
  (table) => [
    check("routines_state_check", valueIn(table.state, routineStates)),
    check(
      "routines_held_until_check",
      sql`(${table.state} = 'held') = (${table.heldUntil} IS NOT NULL)`
    ),
    check("routines_origin_check", valueIn(table.origin, routineOrigins)),
    check("routines_trust_level_check", valueIn(table.trustLevel, trustLevels)),
  ]
);

export const routineVersions = sqliteTable(
  "routine_versions",
  {
    routineId: text("routine_id").notNull(),
    version: integer("version").notNull(),
    manifest: text("manifest").notNull(),
    sourceEventId: text("source_event_id").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.routineId, table.version] })]
);

export const trackers = sqliteTable(
  "trackers",
  {
    trackerId: text("tracker_id").primaryKey(),
    routineId: text("routine_id").notNull(),
    name: text("name").notNull(),
    currentVersion: integer("current_version").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("trackers_routine").on(table.routineId)]
);

export const trackerVersions = sqliteTable(
  "tracker_versions",
  {
    trackerId: text("tracker_id").notNull(),
    routineId: text("routine_id").notNull(),
    version: integer("version").notNull(),
    fields: text("fields").notNull(),
    dayMeaning: text("day_meaning"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.trackerId, table.version] })]
);

export const trackerEntries = sqliteTable(
  "tracker_entries",
  {
    entryId: text("entry_id").primaryKey(),
    routineId: text("routine_id").notNull(),
    trackerId: text("tracker_id").notNull(),
    trackerVersion: integer("tracker_version").notNull(),
    period: text("period").notNull(),
    values: text("values").notNull(),
    origin: text("origin", { enum: entryOrigins }).notNull(),
    recordState: text("record_state", { enum: recordStates }).notNull(),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    sourceEventId: text("source_event_id").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("tracker_entries_tracker_period").on(table.trackerId, table.period),
    check("tracker_entries_origin_check", valueIn(table.origin, entryOrigins)),
    check(
      "tracker_entries_record_state_check",
      valueIn(table.recordState, recordStates)
    ),
    check(
      "tracker_entries_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
  ]
);

export const checkInAnswers = sqliteTable(
  "check_in_answers",
  {
    routineId: text("routine_id").notNull(),
    routineVersion: integer("routine_version").notNull(),
    period: text("period").notNull(),
    entryId: text("entry_id").notNull(),
    sourceEventId: text("source_event_id").notNull(),
    answeredAt: text("answered_at").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.routineId, table.routineVersion, table.period],
    }),
  ]
);

export const entryRevisions = sqliteTable(
  "entry_revisions",
  {
    revisionId: text("revision_id").primaryKey(),
    entryId: text("entry_id").notNull(),
    routineId: text("routine_id").notNull(),
    trackerId: text("tracker_id").notNull(),
    values: text("values").notNull(),
    sourceEventId: text("source_event_id").notNull(),
    revisedAt: text("revised_at").notNull(),
  },
  (table) => [index("entry_revisions_entry").on(table.entryId)]
);

export const queryMisses = sqliteTable(
  "query_misses",
  {
    missId: text("miss_id").primaryKey(),
    kind: text("kind", { enum: queryMissKinds }).notNull(),
    trackerId: text("tracker_id"),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [
    index("query_misses_tracker").on(table.trackerId),
    check("query_misses_kind_check", valueIn(table.kind, queryMissKinds)),
  ]
);
