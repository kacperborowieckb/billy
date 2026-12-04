import { sql } from "drizzle-orm";
import {
  check,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

export const forgetGuard = sqliteTable(
  "forget_guard",
  {
    slot: integer("slot").primaryKey(),
    forgetId: text("forget_id").notNull(),
    approvalId: text("approval_id").notNull(),
    openedAt: text("opened_at").notNull(),
  },
  (table) => [check("forget_guard_one_row", sql`${table.slot} = 0`)]
);

export const forgetRuns = sqliteTable(
  "forget_runs",
  {
    forgetId: text("forget_id").notNull(),
    step: text("step").notNull(),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.forgetId, table.step] })]
);

export const forgetPlans = sqliteTable("forget_plans", {
  forgetId: text("forget_id").primaryKey(),
  pendingApprovalId: text("pending_approval_id").notNull(),
  planHash: text("plan_hash").notNull(),
  plan: text("plan").notNull(),
  createdAt: text("created_at").notNull(),
});
