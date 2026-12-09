import { primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const scriptRunReads = sqliteTable(
  "script_run_reads",
  {
    eventId: text("event_id").notNull(),
    recordId: text("record_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.recordId, table.eventId] })]
);
