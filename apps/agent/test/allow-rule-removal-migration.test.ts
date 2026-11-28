import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const removalMigration = "20261128211906_remove_allow_rules";

const migrationsBeforeRemoval = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < removalMigration
  )
);

const seedBeforeRemoval = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.gen(function* seedEffect() {
      const { database } = yield* AgentStorage;
      yield* database.run(
        sql`INSERT INTO pending_approvals (pending_approval_id, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, state, created_at, expires_at, allow_rule_fingerprint) VALUES ('waiting', 1, 'turn', 'call', 'call_mcp_tool', '{}', 'Create', 'pending', '2026-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z', 'fingerprint')`
      );
    }).pipe(
      Effect.provide(
        AgentStorage.layer(storage, {
          migrations: migrationsBeforeRemoval,
        }).pipe(Layer.orDie)
      )
    )
  );

const migrateFully = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.void.pipe(
      Effect.provide(AgentStorage.layer(storage).pipe(Layer.orDie))
    )
  );

describe("the allow rule removal migration", () => {
  it("keeps a waiting Pending Approval and drops the rule storage", async () => {
    const ownerId = await addOwner(9702);
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(ownerId)
    );

    const stored = await runInDurableObject(agent, async (_instance, state) => {
      await seedBeforeRemoval(state.storage);
      await migrateFully(state.storage);
      const { sql: storage } = state.storage;
      return {
        approvals: storage.exec("SELECT * FROM pending_approvals").toArray(),
        ruleTables: storage
          .exec("SELECT name FROM sqlite_master WHERE name LIKE 'allow_rules%'")
          .toArray(),
      };
    });

    expect(stored.approvals).toEqual([
      expect.objectContaining({
        pending_approval_id: "waiting",
        state: "pending",
        summary: "Create",
      }),
    ]);
    expect(stored.approvals[0]).not.toHaveProperty("allow_rule_fingerprint");
    expect(stored.ruleTables).toEqual([]);
  });
});
