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
import { turnTraces } from "../personal-agent/storage-schema.ts";
import {
  modelTasks,
  requestPartKinds,
} from "../personal-agent/storage-values.ts";

export const traceRequestParts = sqliteTable(
  "trace_request_parts",
  {
    kind: text("kind", { enum: requestPartKinds }).notNull(),
    task: text("task", { enum: modelTasks }).notNull(),
    hash: text("hash").notNull(),
    content: text("content").notNull(),
    lastUsedAt: text("last_used_at").notNull(),
    removedByForget: integer("removed_by_forget", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (table) => [
    primaryKey({ columns: [table.kind, table.task, table.hash] }),
    check(
      "trace_request_parts_kind_check",
      valueIn(table.kind, requestPartKinds)
    ),
    check("trace_request_parts_task_check", valueIn(table.task, modelTasks)),
  ]
);

export const traceRequestPartUses = sqliteTable(
  "trace_request_part_uses",
  {
    traceSequence: integer("trace_sequence")
      .notNull()
      .references(() => turnTraces.sequence, { onDelete: "cascade" }),
    kind: text("kind", { enum: requestPartKinds }).notNull(),
    task: text("task", { enum: modelTasks }).notNull(),
    hash: text("hash").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.traceSequence, table.kind] }),
    index("trace_request_part_uses_part").on(
      table.kind,
      table.task,
      table.hash
    ),
    check(
      "trace_request_part_uses_kind_check",
      valueIn(table.kind, requestPartKinds)
    ),
    check(
      "trace_request_part_uses_task_check",
      valueIn(table.task, modelTasks)
    ),
  ]
);

export const traceStepResponses = sqliteTable(
  "trace_step_responses",
  {
    traceSequence: integer("trace_sequence")
      .notNull()
      .references(() => turnTraces.sequence, { onDelete: "cascade" }),
    step: integer("step").notNull(),
    eventId: text("event_id").notNull(),
    hash: text("hash").notNull(),
    messages: text("messages").notNull(),
    removedByForget: integer("removed_by_forget", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (table) => [
    primaryKey({ columns: [table.traceSequence, table.step] }),
    index("trace_step_responses_event").on(table.eventId),
  ]
);

export const modelCallTraces = sqliteTable(
  "model_call_traces",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    recordedAt: text("recorded_at").notNull(),
    eventId: text("event_id"),
    task: text("task", { enum: modelTasks }).notNull(),
    systemHash: text("system_hash").notNull(),
    toolDefinitionsHash: text("tool_definitions_hash").notNull(),
    record: text("record").notNull(),
    content: text("content").notNull(),
    removedByForget: integer("removed_by_forget", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (table) => [index("model_call_traces_event").on(table.eventId)]
);

export const traceRetentionRuns = sqliteTable(
  "trace_retention_runs",
  {
    slot: integer("slot").primaryKey(),
    ranAt: text("ran_at").notNull(),
  },
  (table) => [check("trace_retention_runs_one_row", sql`${table.slot} = 0`)]
);
