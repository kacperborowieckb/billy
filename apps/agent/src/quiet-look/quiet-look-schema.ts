import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import { selfStartedKinds } from "../goal-lesson/goal-lesson-values.ts";
import {
  outcomeLabels,
  trustLevels,
} from "../personal-agent/storage-values.ts";
import type { HelpCalendarEvent } from "./help-calendar-event.ts";
import {
  goalHelpAnswers,
  goalHelpKinds,
  goalHelpOutcomes,
  quietLookResults,
} from "./quiet-look-values.ts";

export const quietLooks = sqliteTable(
  "quiet_looks",
  {
    eventId: text("event_id").primaryKey(),
    startedAt: text("started_at").notNull(),
    result: text("result", { enum: quietLookResults }),
    watchSuggestedAt: text("watch_suggested_at"),
  },
  (table) => [
    check(
      "quiet_looks_result_check",
      sql`${table.result} IS NULL OR ${valueIn(table.result, quietLookResults)}`
    ),
    index("quiet_looks_started_at").on(table.startedAt),
  ]
);

export const quietLookSubjects = sqliteTable("quiet_look_subjects", {
  subject: text("subject").primaryKey(),
  state: text("state").notNull(),
  seenAt: text("seen_at").notNull(),
});

export const goalHelps = sqliteTable(
  "goal_helps",
  {
    helpId: text("help_id").primaryKey(),
    goalPlanId: text("goal_plan_id").notNull(),
    lookEventId: text("look_event_id").notNull(),
    kind: text("kind", { enum: goalHelpKinds }).notNull(),
    text: text("text").notNull(),
    result: text("result"),
    calendarEvent: text("calendar_event", {
      mode: "json",
    }).$type<HelpCalendarEvent>(),
    triggerId: text("trigger_id"),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    sourceIds: text("source_ids", { mode: "json" })
      .$type<readonly string[]>()
      .notNull(),
    urgent: integer("urgent", { mode: "boolean" }).notNull(),
    createdAt: text("created_at").notNull(),
    messageEventId: text("message_event_id"),
    toldAt: text("told_at"),
    answer: text("answer", { enum: goalHelpAnswers }),
    answerEventId: text("answer_event_id"),
    outcome: text("outcome", { enum: goalHelpOutcomes }),
    settledAt: text("settled_at"),
    selfStartedKind: text("self_started_kind", { enum: selfStartedKinds }),
    label: text("label", { enum: outcomeLabels }),
    labelledAt: text("labelled_at"),
  },
  (table) => [
    check("goal_helps_kind_check", valueIn(table.kind, goalHelpKinds)),
    check(
      "goal_helps_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
    check(
      "goal_helps_answer_check",
      sql`${table.answer} IS NULL OR ${valueIn(table.answer, goalHelpAnswers)}`
    ),
    check(
      "goal_helps_outcome_check",
      sql`${table.outcome} IS NULL OR ${valueIn(table.outcome, goalHelpOutcomes)}`
    ),
    check(
      "goal_helps_self_started_kind_check",
      sql`${table.selfStartedKind} IS NULL OR ${valueIn(table.selfStartedKind, selfStartedKinds)}`
    ),
    check(
      "goal_helps_label_check",
      sql`${table.label} IS NULL OR ${valueIn(table.label, outcomeLabels)}`
    ),
    check(
      "goal_helps_labelled_at_check",
      sql`(${table.label} IS NULL) = (${table.labelledAt} IS NULL)`
    ),
    index("goal_helps_goal_plan").on(table.goalPlanId),
    index("goal_helps_message").on(table.messageEventId),
  ]
);
