import {
  check,
  integer,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import { costLimitWindows } from "./cost-limit-setting.ts";

export const ownerCostLimits = sqliteTable(
  "owner_cost_limits",
  {
    window: text("window", { enum: costLimitWindows }).primaryKey(),
    limitUsd: real("limit_usd"),
    unlimited: integer("unlimited", { mode: "boolean" })
      .notNull()
      .default(false),
    warnedWindowStart: text("warned_window_start"),
    changedAt: text("changed_at").notNull(),
  },
  (table) => [
    check(
      "owner_cost_limits_window_check",
      valueIn(table.window, costLimitWindows)
    ),
  ]
);
