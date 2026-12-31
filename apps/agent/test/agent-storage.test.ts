import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Exit, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { FileObjects } from "../src/file/file-objects.ts";
import { Files } from "../src/file/files.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import type { AgentMigrations } from "../src/personal-agent/agent-storage.ts";
import { Conversation } from "../src/personal-agent/conversation.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";

const firstCaptionMigration = "20261231135121";

const withNextMigration = (nextSql: string): AgentMigrations => ({
  migrations: {
    ...personalAgentMigrations.migrations,
    "29990101000000_next": nextSql,
  },
});

const freshAgent = (name: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(name));

const columnsOf = (table: string) =>
  Effect.gen(function* columnsOfEffect() {
    const { database } = yield* AgentStorage;
    const columns = yield* database.all<{ name: string }>(
      sql`SELECT name FROM pragma_table_info(${table})`
    );
    return columns.map((column) => column.name);
  });

const appendOwnerMessage = Effect.gen(function* appendEffect() {
  const conversation = yield* Conversation;
  yield* conversation.append({
    eventId: "seed",
    rows: [
      {
        kind: "input",
        message: { role: "user", content: "kept" },
        trustLevel: "owner",
        sourceConnections: [],
      },
    ],
  });
});

const readMessages = Effect.gen(function* readEffect() {
  const conversation = yield* Conversation;
  return yield* conversation.history;
});

const runWithMigrations = <A, E>(
  storage: DurableObjectStorage,
  migrations: AgentMigrations | undefined,
  effect: Effect.Effect<A, E, AgentStorage | Conversation>
) =>
  Effect.runPromiseExit(
    effect.pipe(
      Effect.provide(
        Conversation.layer.pipe(
          Layer.provideMerge(AgentStorage.layer(storage, migrations))
        )
      )
    )
  );

const triggersRemovedPermanently: ReadonlySet<string> = new Set([
  "turn_traces_no_delete",
]);

const createTriggerStatement =
  /\bCREATE\s+TRIGGER\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"]?(?<trigger>\w+)/giu;

const triggersThatMigrationsCreate = () =>
  new Set(
    Object.values<string>(personalAgentMigrations.migrations).flatMap(
      (migration) =>
        Array.from(
          migration.matchAll(createTriggerStatement),
          (match) => match.groups?.trigger ?? ""
        )
    )
  );

const triggersIn = (storage: DurableObjectStorage) =>
  storage.sql
    .exec<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'trigger'"
    )
    .toArray()
    .map((trigger) => trigger.name);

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

const collectThenRollBack = (
  storage: DurableObjectStorage,
  probe: () => readonly string[]
) => {
  const rollBack = new Error("roll back the probe");
  const collected: string[] = [];
  try {
    storage.transactionSync(() => {
      collected.push(...probe());
      throw rollBack;
    });
  } catch (error) {
    if (error !== rollBack) {
      throw error;
    }
  }
  return collected;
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
  return collectThenRollBack(storage, () => {
    const seeded = new Set<string>();
    for (const child of cascadeChildren) {
      seedWithParents(storage, child, seeded);
    }
    apply(storage, migration);
    return cascadeChildren.filter(
      (child) => tableExists(storage, child) && rowCountOf(storage, child) === 0
    );
  });
};

const lostChildRows = (
  storage: DurableObjectStorage,
  { migrations }: AgentMigrations
) => {
  storage.sql.exec("PRAGMA ignore_check_constraints = ON");
  return Object.entries<string>(migrations)
    .toSorted(([left], [right]) => left.localeCompare(right))
    .flatMap(([name, migration]) => {
      const lost = childTablesThatLoseRows(storage, migration);
      storage.transactionSync(() => apply(storage, migration));
      return lost.map((child) => `${name} deletes the rows of ${child}`);
    });
};

describe("Personal Agent migrations", () => {
  it("keeps existing rows and applies a later migration once", async () => {
    const agent = await freshAgent("owner-upgrade");

    await runInDurableObject(agent, async (_instance, state) => {
      await runWithMigrations(state.storage, undefined, appendOwnerMessage);

      const upgrade = withNextMigration(
        "ALTER TABLE conversation_messages ADD COLUMN edited_at text;"
      );
      const afterUpgrade = await runWithMigrations(
        state.storage,
        upgrade,
        Effect.zip(readMessages, columnsOf("conversation_messages"))
      );
      const afterSecondStart = await runWithMigrations(
        state.storage,
        upgrade,
        columnsOf("conversation_messages")
      );

      expect(afterUpgrade).toEqual(
        Exit.succeed([
          [{ role: "user", content: "kept" }],
          expect.arrayContaining(["edited_at", "message"]),
        ])
      );
      expect(Exit.isSuccess(afterSecondStart)).toBe(true);
    });
  });

  it("finds a File from before the captions by its name and its extract", async () => {
    const ownerId = OwnerIdSchema.make("owner-earlier-file");
    const agent = await freshAgent(ownerId);

    await runInDurableObject(agent, async (_instance, state) => {
      await state.storage.deleteAll();
      const beforeCaptions: AgentMigrations = {
        migrations: Object.fromEntries(
          Object.entries(personalAgentMigrations.migrations).filter(
            ([name]) => name < firstCaptionMigration
          )
        ),
      };
      await runWithMigrations(state.storage, beforeCaptions, Effect.void);
      state.storage.sql.exec(
        `INSERT INTO files (file_id, owner_id, kind, media_type, byte_size, name, source_event_id, channel, origin, trust_level, version, extract_state, extract, created_at)
         VALUES ('lease', 'owner-earlier-file', 'pdf', 'application/pdf', 3, 'PDF 2026-11-02', 'turn-file', 'telegram', 'owner_sent', 'untrusted', 1, 'done', 'Notice period: 3 months', '2026-11-02T09:00:00.000Z')`
      );

      const found = await runWithMigrations(
        state.storage,
        undefined,
        Effect.gen(function* findEarlierFile() {
          const files = yield* Files;
          return yield* Effect.forEach(["notice", "2026-11-02"], (query) =>
            files.find({ query, limit: 5 })
          );
        }).pipe(
          Effect.provide(
            Files.layer(ownerId).pipe(
              Layer.provide(FileObjects.layer(ownerId, () => env.FILES))
            )
          )
        )
      );

      const earlierFile = [
        expect.objectContaining({ fileId: "lease", caption: null }),
      ];
      expect(found).toEqual(Exit.succeed([earlierFile, earlierFile]));
    });
  });

  it("leaves no partial schema when a migration fails", async () => {
    const agent = await freshAgent("owner-failed-migration");

    await runInDurableObject(agent, async (_instance, state) => {
      await runWithMigrations(state.storage, undefined, appendOwnerMessage);

      const failing = withNextMigration(
        [
          "ALTER TABLE conversation_messages ADD COLUMN half_done text;",
          "THIS IS NOT SQL;",
        ].join("\n--> statement-breakpoint\n")
      );
      const failedStart = await runWithMigrations(
        state.storage,
        failing,
        readMessages
      );
      const restart = await runWithMigrations(
        state.storage,
        undefined,
        Effect.zip(readMessages, columnsOf("conversation_messages"))
      );

      expect(Exit.isFailure(failedStart)).toBe(true);
      expect(JSON.stringify(failedStart)).toContain("MigrationFailed");
      expect(Exit.isSuccess(restart)).toBe(true);
      if (Exit.isSuccess(restart)) {
        const [messages, columns] = restart.value;
        expect(messages).toEqual([{ role: "user", content: "kept" }]);
        expect(columns).not.toContain("half_done");
      }
    });
  });

  it("keeps each trigger that a migration creates, also across a table rebuild", async () => {
    const agent = await freshAgent("owner-triggers");

    await runInDurableObject(agent, async (_instance, state) => {
      await runWithMigrations(state.storage, undefined, appendOwnerMessage);

      const expected = [...triggersThatMigrationsCreate()].filter(
        (trigger) => !triggersRemovedPermanently.has(trigger)
      );
      expect(triggersIn(state.storage).toSorted()).toEqual(expected.toSorted());
    });
  });

  it("keeps the rows of each cascade child in each migration", async () => {
    const agent = await freshAgent("owner-child-rows");

    await runInDurableObject(agent, async (_instance, state) => {
      await state.storage.deleteAll();

      expect(lostChildRows(state.storage, personalAgentMigrations)).toEqual([]);
    });
  });
});
