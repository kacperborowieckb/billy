import { check, index, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import { coachingSignalStates } from "./coaching-signal-states.ts";
import { coachingSignalKinds } from "./coaching-signal.ts";

export const coachingSignals = sqliteTable(
  "coaching_signals",
  {
    signalKey: text("signal_key").primaryKey(),
    routineId: text("routine_id").notNull(),
    otherRoutineId: text("other_routine_id"),
    kind: text("kind", { enum: coachingSignalKinds }).notNull(),
    numbers: text("numbers").notNull(),
    state: text("state", { enum: coachingSignalStates }).notNull(),
    foundAt: text("found_at").notNull(),
    sentAt: text("sent_at"),
    proactiveEventId: text("proactive_event_id"),
    coolDownUntil: text("cool_down_until"),
  },
  (table) => [
    index("coaching_signals_routine").on(table.routineId),
    index("coaching_signals_other_routine").on(table.otherRoutineId),
    index("coaching_signals_sent_at").on(table.sentAt),
    check(
      "coaching_signals_kind_check",
      valueIn(table.kind, coachingSignalKinds)
    ),
    check(
      "coaching_signals_state_check",
      valueIn(table.state, coachingSignalStates)
    ),
  ]
);
