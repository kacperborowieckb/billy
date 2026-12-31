import { sql } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { Effect } from "effect";

import { wordFormsOf } from "./word-forms.ts";

export const notesFts = sqliteTable("notes_fts", {
  noteId: text("note_id").notNull(),
  text: text("text").notNull(),
  url: text("url").notNull(),
});

export const matchesQuery = (match: string) => sql`${notesFts} MATCH ${match}`;

export const bestMatchFirst = sql`bm25(${notesFts})`;

type MatchesBestFirst = readonly string[];

const wordsOfQuery = (query: string): readonly string[] =>
  query.match(/[\p{L}\p{N}]+/gu) ?? [];

const quoted = (word: string) => `"${word}"`;

const anyOf = (words: readonly string[]) => words.map(quoted).join(" OR ");

const allOf = (words: readonly string[]) => words.map(quoted).join(" AND ");

export const anyWordMatchOf = (query: string): string | undefined => {
  const words = wordsOfQuery(query);
  return words.length === 0 ? undefined : anyOf(words);
};

export const exactMatchesOf = (query: string): MatchesBestFirst => {
  const words = wordsOfQuery(query);
  return words.length === 0 ? [] : [allOf(words), anyOf(words)];
};

export const wordFormMatchesOf = (query: string): MatchesBestFirst => {
  const words = [...new Set(wordsOfQuery(query))];
  if (words.length === 0) {
    return [];
  }
  const formsOfWords = words.map(wordFormsOf);
  const exactWordsWeighTwice = [...words, ...formsOfWords.flat()];
  return [
    allOf(words),
    formsOfWords.map((forms) => `(${anyOf(forms)})`).join(" AND "),
    anyOf(exactWordsWeighTwice),
  ];
};

type RankedSearch<Found, E, R> = (
  match: string,
  limit: number,
  alreadyFound: readonly Found[]
) => Effect.Effect<readonly Found[], E, R>;

export const bestMatchesUpTo = Effect.fnUntraced(function* bestMatchesUpTo<
  Found,
  E,
  R,
>(matches: MatchesBestFirst, limit: number, ranked: RankedSearch<Found, E, R>) {
  const found: Found[] = [];
  for (const match of matches) {
    if (found.length < limit) {
      found.push(...(yield* ranked(match, limit - found.length, found)));
    }
  }
  return found;
});
