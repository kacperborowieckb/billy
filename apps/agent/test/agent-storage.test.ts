import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Exit, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import type { AgentMigrations } from "../src/personal-agent/agent-storage.ts";
import { Conversation } from "../src/personal-agent/conversation.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";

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
});
