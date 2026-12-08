import { integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

import { outboxSendStates } from "../personal-agent/storage-values.ts";

export const outboxSends = sqliteTable(
  "outbox_sends",
  {
    sendId: integer("send_id").primaryKey({ autoIncrement: true }),
    eventId: text("event_id").notNull(),
    toolCallId: text("tool_call_id").notNull(),
    grantId: text("grant_id").notNull(),
    catalogId: text("catalog_id").notNull(),
    tool: text("tool").notNull(),
    arguments: text("arguments").notNull(),
    expectedFingerprint: text("expected_fingerprint").notNull(),
    target: text("target").notNull(),
    queuedAt: text("queued_at").notNull(),
    sendAt: text("send_at").notNull(),
    state: text("state", { enum: outboxSendStates }).notNull(),
    claimedAt: text("claimed_at"),
    cancelledByPress: text("cancelled_by_press"),
    settledAt: text("settled_at"),
  },
  (table) => [unique().on(table.eventId, table.toolCallId)]
);
