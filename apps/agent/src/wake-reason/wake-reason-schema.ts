import {
  check,
  index,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import { wakeReasons, wakeSubjectKinds } from "./wake-reason-values.ts";

export const wakeReasonRows = sqliteTable(
  "wake_reasons",
  {
    eventId: text("event_id").notNull(),
    subjectKind: text("subject_kind", { enum: wakeSubjectKinds }).notNull(),
    subjectId: text("subject_id").notNull(),
    reason: text("reason", { enum: wakeReasons }).notNull(),
    wokeAt: text("woke_at").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.eventId, table.subjectKind, table.subjectId],
    }),
    check(
      "wake_reasons_subject_kind_check",
      valueIn(table.subjectKind, wakeSubjectKinds)
    ),
    check("wake_reasons_reason_check", valueIn(table.reason, wakeReasons)),
    index("wake_reasons_woke_at").on(table.wokeAt),
    index("wake_reasons_subject").on(table.subjectKind, table.subjectId),
  ]
);
