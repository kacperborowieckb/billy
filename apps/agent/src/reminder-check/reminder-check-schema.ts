import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import { reminderCheckResults } from "./reminder-check-values.ts";

export const reminderChecks = sqliteTable(
  "reminder_checks",
  {
    checkId: text("check_id").primaryKey(),
    scheduleId: text("schedule_id").notNull(),
    dueAt: text("due_at").notNull(),
    scheduleChangedAt: text("schedule_changed_at").notNull(),
    checkedAt: text("checked_at").notNull(),
    result: text("result", { enum: reminderCheckResults }).notNull(),
    help: text("help"),
    turnEventId: text("turn_event_id"),
    doneWords: text("done_words"),
    ownerMessagesThrough: integer("owner_messages_through"),
    skippedAt: text("skipped_at"),
    dueLabel: text("due_label"),
    briefEventId: text("brief_event_id"),
    shownAt: text("shown_at"),
  },
  (table) => [
    unique("reminder_checks_occurrence").on(table.scheduleId, table.dueAt),
    index("reminder_checks_brief").on(table.briefEventId),
    check(
      "reminder_checks_result_check",
      valueIn(table.result, reminderCheckResults)
    ),
    check(
      "reminder_checks_help_check",
      sql`(${table.result} = 'help') = (${table.help} IS NOT NULL)`
    ),
    check(
      "reminder_checks_done_check",
      sql`(${table.result} = 'done') = (${table.turnEventId} IS NOT NULL) AND (${table.result} = 'done') = (${table.doneWords} IS NOT NULL) AND (${table.result} = 'done') = (${table.ownerMessagesThrough} IS NOT NULL)`
    ),
    check(
      "reminder_checks_skipped_check",
      sql`(${table.skippedAt} IS NULL) = (${table.dueLabel} IS NULL) AND (${table.skippedAt} IS NULL OR ${table.result} = 'done')`
    ),
  ]
);
