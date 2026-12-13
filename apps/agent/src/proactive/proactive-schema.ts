import { sql } from "drizzle-orm";
import { check, index, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import {
  outcomeLabels,
  proactiveMessageKinds,
  proactiveOutcomes,
} from "../personal-agent/storage-values.ts";

export const proactiveMessages = sqliteTable(
  "proactive_messages",
  {
    eventId: text("event_id").primaryKey(),
    sentMessageId: text("sent_message_id"),
    openLoopIds: text("open_loop_ids").notNull(),
    outcome: text("outcome", { enum: proactiveOutcomes }),
    plannedAt: text("planned_at").notNull(),
    sentAt: text("sent_at"),
    sentTimeZone: text("sent_time_zone"),
    windowEndsAt: text("window_ends_at"),
    connectedEventId: text("connected_event_id").unique(),
    outcomeLabel: text("outcome_label", { enum: outcomeLabels }),
    kind: text("kind", { enum: proactiveMessageKinds }),
  },
  (table) => [
    check(
      "proactive_messages_outcome_check",
      sql`${table.outcome} IS NULL OR ${valueIn(table.outcome, proactiveOutcomes)}`
    ),
    check(
      "proactive_messages_outcome_sent_check",
      sql`${table.outcome} IS NULL OR (${table.sentMessageId} IS NOT NULL AND ${table.windowEndsAt} IS NOT NULL)`
    ),
    check(
      "proactive_messages_outcome_label_check",
      sql`${table.outcomeLabel} IS NULL OR ${valueIn(table.outcomeLabel, outcomeLabels)}`
    ),
    check(
      "proactive_messages_kind_check",
      sql`${table.kind} IS NULL OR ${valueIn(table.kind, proactiveMessageKinds)}`
    ),
    index("proactive_messages_sent_at").on(table.sentAt),
  ]
);
