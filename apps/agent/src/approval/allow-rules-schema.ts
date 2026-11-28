import { index, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const allowRules = sqliteTable(
  "allow_rules",
  {
    catalogId: text("catalog_id").notNull(),
    tool: text("tool").notNull(),
    fingerprint: text("fingerprint").notNull(),
    allowRuleId: text("allow_rule_id").notNull(),
    expiresAt: text("expires_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.catalogId, table.tool] }),
    index("allow_rules_expiry").on(table.expiresAt),
  ]
);
