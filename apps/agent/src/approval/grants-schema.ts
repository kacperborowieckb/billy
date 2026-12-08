import { sql } from "drizzle-orm";
import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const grants = sqliteTable(
  "grants",
  {
    createdFrom: text("created_from").primaryKey(),
    kind: text("kind").notNull(),
    target: text("target").notNull(),
    createdAt: text("created_at").notNull(),
    uses: integer("uses").notNull().default(0),
    lastUsedAt: text("last_used_at"),
    revokedAt: text("revoked_at"),
  },
  (table) => [
    uniqueIndex("grants_live_kind_target")
      .on(table.kind, table.target)
      .where(sql`${table.revokedAt} IS NULL`),
  ]
);
