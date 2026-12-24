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
import type { HelpRule } from "../goal-lesson/help-rule.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";
import {
  goalPlanEndReasons,
  goalPlanStarters,
  goalPlanStates,
  goalQuestionAnswers,
  goalWebSearchRules,
} from "./goal-plan-values.ts";

export const goalPlans = sqliteTable(
  "goal_plans",
  {
    goalPlanId: text("goal_plan_id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    goal: text("goal").notNull(),
    why: text("why").notNull(),
    doneWhen: text("done_when").notNull(),
    nextStep: text("next_step").notNull(),
    billyCan: text("billy_can").notNull(),
    notesTrustLevel: text("notes_trust_level", { enum: trustLevels }).notNull(),
    routineIds: text("routine_ids", { mode: "json" })
      .$type<readonly string[]>()
      .notNull(),
    profileEntryIds: text("profile_entry_ids", { mode: "json" })
      .$type<readonly string[]>()
      .notNull(),
    sourceEventId: text("source_event_id").notNull(),
    state: text("state", { enum: goalPlanStates }).notNull(),
    endReason: text("end_reason", { enum: goalPlanEndReasons }),
    version: integer("version").notNull(),
    createdAt: text("created_at").notNull(),
    changedAt: text("changed_at").notNull(),
    briefEventId: text("brief_event_id"),
    shownAt: text("shown_at"),
    startedBy: text("started_by", { enum: goalPlanStarters })
      .notNull()
      .default("owner"),
    webSearch: text("web_search", { enum: goalWebSearchRules }),
    helpRules: text("help_rules", { mode: "json" })
      .$type<readonly HelpRule[]>()
      .notNull()
      .default([]),
  },
  (table) => [
    check("goal_plans_state_check", valueIn(table.state, goalPlanStates)),
    check(
      "goal_plans_end_reason_check",
      sql`(${table.state} = 'ended') = (${table.endReason} IS NOT NULL)`
    ),
    check(
      "goal_plans_notes_trust_level_check",
      valueIn(table.notesTrustLevel, trustLevels)
    ),
    check(
      "goal_plans_started_by_check",
      valueIn(table.startedBy, goalPlanStarters)
    ),
  ]
);

export const goalPlanQuestions = sqliteTable(
  "goal_plan_questions",
  {
    questionId: text("question_id").primaryKey(),
    goalPlanId: text("goal_plan_id").notNull(),
    evidenceId: text("evidence_id").notNull(),
    openedAt: text("opened_at").notNull(),
    briefEventId: text("brief_event_id"),
    askedAt: text("asked_at"),
    answer: text("answer", { enum: goalQuestionAnswers }),
  },
  (table) => [
    unique("goal_plan_questions_evidence").on(
      table.goalPlanId,
      table.evidenceId
    ),
    index("goal_plan_questions_brief").on(table.briefEventId),
  ]
);
