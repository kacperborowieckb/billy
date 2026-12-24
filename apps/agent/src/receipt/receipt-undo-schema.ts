import {
  index,
  integer,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

export const receiptUndos = sqliteTable(
  "receipt_undos",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    eventId: text("event_id").notNull(),
    toolCallId: text("tool_call_id").notNull(),
    inverse: text("inverse").notNull(),
    listed: integer("listed", { mode: "boolean" }).notNull().default(false),
    ownerLine: text("owner_line"),
    recordedAt: text("recorded_at").notNull(),
    undoneAt: text("undone_at"),
  },
  (table) => [
    unique().on(table.eventId, table.toolCallId),
    index("receipt_undos_listed").on(table.listed, table.undoneAt),
  ]
);

export const changesWithoutUndo = sqliteTable(
  "changes_without_undo",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    eventId: text("event_id").notNull(),
    toolCallId: text("tool_call_id").notNull(),
    change: text("change").notNull(),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [
    unique().on(table.eventId, table.toolCallId),
    index("changes_without_undo_recorded").on(table.recordedAt),
  ]
);
