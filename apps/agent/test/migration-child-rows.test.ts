import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";

type Migrations = Readonly<Record<string, string>>;

const rowsOf = <Row extends Record<string, SqlStorageValue>>(
  storage: DurableObjectStorage,
  query: string,
  ...bindings: string[]
) => storage.sql.exec<Row>(query, ...bindings).toArray();

const foreignKeysIn = (storage: DurableObjectStorage) =>
  rowsOf<{ child: string; parent: string; onDelete: string }>(
    storage,
    `SELECT m.name AS child, f."table" AS parent, f.on_delete AS onDelete
     FROM sqlite_master AS m, pragma_foreign_key_list(m.name) AS f
     WHERE m.type = 'table' AND m.name NOT LIKE '\\_cf\\_%' ESCAPE '\\'`
  );

const tableExists = (storage: DurableObjectStorage, table: string) =>
  rowsOf(
    storage,
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
    table
  ).length > 0;

const rowCountOf = (storage: DurableObjectStorage, table: string) =>
  storage.sql
    .exec<{ rows: number }>(`SELECT count(*) AS rows FROM "${table}"`)
    .one().rows;

const insertPlaceholderRow = (storage: DurableObjectStorage, table: string) => {
  const columns = rowsOf<{ name: string }>(
    storage,
    "SELECT name FROM pragma_table_info(?)",
    table
  );
  const names = columns.map((column) => `"${column.name}"`).join(", ");
  const values = columns.map(() => "1").join(", ");
  storage.sql.exec(`INSERT INTO "${table}" (${names}) VALUES (${values})`);
};

const seedWithParents = (
  storage: DurableObjectStorage,
  table: string,
  seeded: Set<string>
) => {
  if (seeded.has(table)) {
    return;
  }
  seeded.add(table);
  for (const key of foreignKeysIn(storage)) {
    if (key.child === table) {
      seedWithParents(storage, key.parent, seeded);
    }
  }
  insertPlaceholderRow(storage, table);
};

const apply = (storage: DurableObjectStorage, migration: string) => {
  for (const statement of migration.split("--> statement-breakpoint")) {
    storage.sql.exec(statement);
  }
};

const resultThenRollBack = <A>(
  storage: DurableObjectStorage,
  probe: () => A
) => {
  const rollBack = new Error("roll back the probe");
  const results: A[] = [];
  try {
    storage.transactionSync(() => {
      results.push(probe());
      throw rollBack;
    });
  } catch (error) {
    if (error !== rollBack) {
      throw error;
    }
  }
  return results;
};

const childTablesThatLoseRows = (
  storage: DurableObjectStorage,
  migration: string
) => {
  const cascadeChildren = [
    ...new Set(
      foreignKeysIn(storage)
        .filter((key) => key.onDelete === "CASCADE")
        .map((key) => key.child)
    ),
  ];
  return resultThenRollBack(storage, () => {
    const seeded = new Set<string>();
    for (const child of cascadeChildren) {
      seedWithParents(storage, child, seeded);
    }
    apply(storage, migration);
    return cascadeChildren.filter(
      (child) => tableExists(storage, child) && rowCountOf(storage, child) === 0
    );
  }).flat();
};

const lostChildRows = (
  storage: DurableObjectStorage,
  migrations: Migrations
) => {
  storage.sql.exec("PRAGMA ignore_check_constraints = ON");
  return Object.entries(migrations)
    .toSorted(([left], [right]) => left.localeCompare(right))
    .flatMap(([name, migration]) => {
      const lost = childTablesThatLoseRows(storage, migration);
      storage.transactionSync(() => apply(storage, migration));
      return lost.map((child) => `${name} deletes the rows of ${child}`);
    });
};

const emptyDatabase = async (owner: string) => {
  const agent = await personalAgentFor(
    env.PERSONAL_AGENT,
    OwnerIdSchema.make(owner)
  );
  return async <A>(use: (storage: DurableObjectStorage) => A) =>
    await runInDurableObject(agent, async (_instance, state) => {
      await state.storage.deleteAll();
      return use(state.storage);
    });
};

const plainRebuildOfNotes = [
  "CREATE TABLE `__new_notes` AS SELECT * FROM `notes`;",
  "DROP TABLE `notes`;",
  "ALTER TABLE `__new_notes` RENAME TO `notes`;",
].join("--> statement-breakpoint\n");

describe("Personal Agent migrations and cascade child rows", () => {
  it("keeps the child rows in each migration", async () => {
    const onEmptyDatabase = await emptyDatabase("owner-child-rows");

    const lost = await onEmptyDatabase((storage) =>
      lostChildRows(storage, personalAgentMigrations.migrations)
    );

    expect(lost).toEqual([]);
  });

  it("reports a rebuild of a parent table that does not keep the child rows", async () => {
    const onEmptyDatabase = await emptyDatabase("owner-child-rows-lost");

    const lost = await onEmptyDatabase((storage) =>
      lostChildRows(storage, {
        ...personalAgentMigrations.migrations,
        "29990101000000_plain_rebuild": plainRebuildOfNotes,
      })
    );

    expect(lost).toEqual([
      "29990101000000_plain_rebuild deletes the rows of note_links",
    ]);
  });
});
