import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import { startReasons, trustLevels, writeBackKinds } from "./storage-values.ts";

export const turnProgress = sqliteTable(
  "turn_progress",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    eventId: text("event_id").notNull(),
    message: text("message").notNull(),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [index("turn_progress_event").on(table.eventId)]
);

export const turnContextBlocks = sqliteTable("turn_context_blocks", {
  eventId: text("event_id").primaryKey(),
  text: text("text").notNull(),
  sourceConnections: text("source_connections", { mode: "json" })
    .$type<readonly string[]>()
    .notNull()
    .default([]),
  startTrustLevel: text("start_trust_level", { enum: trustLevels })
    .notNull()
    .default("owner"),
  ownTrustLevel: text("own_trust_level", { enum: trustLevels })
    .notNull()
    .default("owner"),
  startReason: text("start_reason", { enum: startReasons }),
  recordedAt: text("recorded_at").notNull(),
});

export const turnReceipts = sqliteTable("turn_receipts", {
  eventId: text("event_id").primaryKey(),
  receipt: text("receipt").notNull(),
  recordedAt: text("recorded_at").notNull(),
});

export const turnOutsideChanges = sqliteTable(
  "turn_unallowed_changes",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    eventId: text("event_id").notNull(),
    toolCallId: text("tool_call_id").notNull(),
  },
  (table) => [index("turn_unallowed_changes_event").on(table.eventId)]
);

export const turnStoredInputs = sqliteTable(
  "turn_stored_inputs",
  {
    eventId: text("event_id").notNull(),
    toolCallId: text("tool_call_id").notNull(),
    input: text("input").notNull(),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.toolCallId] })]
);

export const turnTargetLabels = sqliteTable(
  "turn_target_labels",
  {
    eventId: text("event_id").notNull(),
    toolCallId: text("tool_call_id").notNull(),
    label: text("label").notNull(),
    spoken: text("spoken"),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.toolCallId] })]
);

export const turnGrantedCalls = sqliteTable(
  "turn_granted_calls",
  {
    eventId: text("event_id").notNull(),
    toolCallId: text("tool_call_id").notNull(),
    target: text("target").notNull(),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.toolCallId] })]
);

export const writeBackMarkers = sqliteTable(
  "write_back_markers",
  {
    eventId: text("event_id").primaryKey(),
    kind: text("kind", { enum: writeBackKinds }).notNull(),
    localTime: text("local_time").notNull(),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [
    check("write_back_markers_kind_check", valueIn(table.kind, writeBackKinds)),
  ]
);

export const turnModelSteps = sqliteTable(
  "turn_model_steps",
  {
    eventId: text("event_id").notNull(),
    modelStepKey: integer("model_step_key").notNull(),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.modelStepKey] })]
);
