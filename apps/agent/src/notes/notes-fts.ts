import { sql } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";

export const notesFts = sqliteTable("notes_fts", {
  noteId: text("note_id").notNull(),
  text: text("text").notNull(),
  url: text("url").notNull(),
});

export const matchesQuery = (match: string) => sql`${notesFts} MATCH ${match}`;

export const bestMatchFirst = sql`bm25(${notesFts})`;

export interface FtsMatches {
  readonly allWords: string;
  readonly anyWord: string;
}

export const ftsMatchesOf = (query: string): FtsMatches | undefined => {
  const words = query.match(/[\p{L}\p{N}]+/gu);
  if (words === null) {
    return undefined;
  }
  const quoted = words.map((word) => `"${word}"`);
  return { allWords: quoted.join(" AND "), anyWord: quoted.join(" OR ") };
};
