import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const packageDirectory = path.join(import.meta.dirname, "..");
const migrationsDirectory = "./src/personal-agent/migrations";

const printFirstMigration = `
  import bundle from "${migrationsDirectory}/migrations.js";
  const [first] = Object.entries(bundle.migrations);
  process.stdout.write(JSON.stringify(first));
`;

describe("the SQL load hook of the control CLI", () => {
  it("lets plain Node load a module that imports a migration", () => {
    const output = execFileSync(
      process.execPath,
      [
        "--import",
        "./control/load-sql-as-text.ts",
        "--input-type=module",
        "--eval",
        printFirstMigration,
      ],
      { cwd: packageDirectory, encoding: "utf-8" }
    );

    const [folder, sql] = JSON.parse(output) as [string, string];

    expect(sql).toBe(
      readFileSync(
        path.join(
          packageDirectory,
          migrationsDirectory,
          folder,
          "migration.sql"
        ),
        "utf-8"
      )
    );
  });
});
