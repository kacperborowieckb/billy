import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { keepRowCounter } from "./keep-row-counter.ts";

const handKeptRowTrust = readFileSync(
  new URL(
    "../../src/personal-agent/migrations/20261128110721_conversation_row_trust/migration.sql",
    import.meta.url
  ),
  "utf-8"
);

const counterStatements =
  /DELETE FROM `sqlite_sequence`.*?\(.*?;--> statement-breakpoint\n/su;

const rebuild = (table: string) =>
  [
    `CREATE TABLE \`__new_${table}\` (`,
    "\t`sequence` integer PRIMARY KEY AUTOINCREMENT",
    ");--> statement-breakpoint",
    `DROP TABLE \`${table}\`;--> statement-breakpoint`,
    `ALTER TABLE \`__new_${table}\` RENAME TO \`${table}\`;--> statement-breakpoint`,
  ].join("\n");
describe("keepRowCounter", () => {
  it("adds the statements that the hand edit of the row trust migration has", () => {
    const generated = handKeptRowTrust.replace(counterStatements, "");
    expect(generated).not.toContain("sqlite_sequence");
    expect(keepRowCounter(generated)).toBe(handKeptRowTrust);
  });

  it("changes nothing when the migration keeps the counter already", () => {
    expect(keepRowCounter(handKeptRowTrust)).toBe(handKeptRowTrust);
  });

  it("changes nothing for a rebuilt table without AUTOINCREMENT", () => {
    const sql = [
      "CREATE TABLE `__new_notes` (",
      "\t`id` text PRIMARY KEY",
      ");--> statement-breakpoint",
      "DROP TABLE `notes`;--> statement-breakpoint",
      "ALTER TABLE `__new_notes` RENAME TO `notes`;",
    ].join("\n");
    expect(keepRowCounter(sql)).toBe(sql);
  });

  it("covers each rebuilt table with AUTOINCREMENT", () => {
    const kept = keepRowCounter(`${rebuild("a_rows")}\n${rebuild("b_rows")}`);
    expect(kept.match(/INSERT INTO `sqlite_sequence`/gu)).toHaveLength(2);
    expect(kept.indexOf("'__new_a_rows', `seq`")).toBeLessThan(
      kept.indexOf("DROP TABLE `a_rows`")
    );
    expect(kept.indexOf("'__new_b_rows', `seq`")).toBeLessThan(
      kept.indexOf("DROP TABLE `b_rows`")
    );
  });

  it("covers a table definition that holds a semicolon", () => {
    const sql = [
      "CREATE TABLE `__new_a_rows` (",
      "\t`sequence` integer PRIMARY KEY AUTOINCREMENT,",
      "\t`text` text DEFAULT 'a;b'",
      ");--> statement-breakpoint",
      "DROP TABLE `a_rows`;--> statement-breakpoint",
    ].join("\n");
    expect(keepRowCounter(sql)).toContain("INSERT INTO `sqlite_sequence`");
  });
});
