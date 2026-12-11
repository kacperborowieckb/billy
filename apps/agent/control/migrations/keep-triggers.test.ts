import { DatabaseSync } from "node:sqlite";

import { describe, expect, it } from "vitest";

import { keepTriggers } from "./keep-triggers.ts";
import {
  migrationFolderNamesIn,
  personalAgentMigrationsDirectory,
  readMigrationSql,
} from "./migration-files.ts";

const committedMigrations = migrationFolderNamesIn(
  personalAgentMigrationsDirectory
).map(readMigrationSql);

const rebuildOf = (table: string) =>
  [
    `CREATE TABLE \`__new_${table}\` AS SELECT * FROM \`${table}\`;--> statement-breakpoint`,
    `DROP TABLE \`${table}\`;--> statement-breakpoint`,
    `ALTER TABLE \`__new_${table}\` RENAME TO \`${table}\`;`,
  ].join("\n");

const triggersAfter = (migrations: readonly string[]) => {
  const database = new DatabaseSync(":memory:");
  for (const migration of migrations) {
    database.exec(migration);
  }
  const triggers = database
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name"
    )
    .all();
  database.close();
  return triggers;
};

describe("keepTriggers", () => {
  it.each(["triggers", "notes", "journal_entries"])(
    "keeps each trigger across a rebuild of %s",
    (table) => {
      const migration = keepTriggers(rebuildOf(table), committedMigrations);
      expect(triggersAfter([...committedMigrations, migration])).toEqual(
        triggersAfter(committedMigrations)
      );
    }
  );

  it("changes nothing when no table is rebuilt", () => {
    const sql = "ALTER TABLE `triggers` ADD `extra` text;";
    expect(keepTriggers(sql, committedMigrations)).toBe(sql);
  });
});
