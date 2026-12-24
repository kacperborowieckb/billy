import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import { goalJobKinds } from "../goal-lesson/goal-lesson-values.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";
import { plannedJobStates } from "./planned-job-values.ts";

const textList = (name: string) =>
  text(name, { mode: "json" }).$type<readonly string[]>().notNull();

export const plannedJobs = sqliteTable(
  "planned_jobs",
  {
    plannedJobId: text("planned_job_id").primaryKey(),
    goalPlanId: text("goal_plan_id").notNull(),
    scheduleId: text("schedule_id").notNull(),
    task: text("task").notNull(),
    reason: text("reason").notNull(),
    kind: text("kind", { enum: goalJobKinds }).notNull(),
    privateWords: textList("private_words"),
    findingIds: textList("finding_ids"),
    dueAt: text("due_at").notNull(),
    state: text("state", { enum: plannedJobStates }).notNull(),
    plannedInEventId: text("planned_in_event_id").notNull(),
    startEventId: text("start_event_id"),
    watchSuggestedAt: text("watch_suggested_at"),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    sourceConnections: textList("source_connections"),
    ownAccountsRead: textList("own_accounts_read"),
    gotUntrustedFileText: integer("got_untrusted_file_text", {
      mode: "boolean",
    }).notNull(),
    mayHoldPrivateText: integer("may_hold_private_text", {
      mode: "boolean",
    }).notNull(),
    knowsPrivateText: integer("knows_private_text", {
      mode: "boolean",
    }).notNull(),
    recordIds: textList("record_ids"),
    plannedAt: text("planned_at").notNull(),
    changedAt: text("changed_at").notNull(),
  },
  (table) => [
    uniqueIndex("planned_jobs_one_open")
      .on(table.goalPlanId)
      .where(sql`${table.state} = 'open'`),
    index("planned_jobs_goal").on(table.goalPlanId, table.plannedAt),
    check("planned_jobs_kind_check", valueIn(table.kind, goalJobKinds)),
    check("planned_jobs_state_check", valueIn(table.state, plannedJobStates)),
    check(
      "planned_jobs_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
  ]
);
