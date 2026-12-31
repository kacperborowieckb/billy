import { sql } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";

export const filesFts = sqliteTable("files_fts", {
  fileId: text("file_id").notNull(),
  name: text("name").notNull(),
  extract: text("extract").notNull(),
  caption: text("caption").notNull(),
});

export const fileMatchesQuery = (match: string) =>
  sql`${filesFts} MATCH ${match}`;

export const bestFileMatchFirst = sql`bm25(${filesFts})`;
