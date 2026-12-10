import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const triggersMigration = "20261210100831_triggers";

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < triggersMigration
  )
);

const seededBefore = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.gen(function* seedEffect() {
      const { database } = yield* AgentStorage;
      yield* database.run(
        sql`INSERT INTO turn_traces (owner_id, recorded_at, event_id, result, record) VALUES ('owner', '2026-01-01T00:00:00.000Z', 'event', 'model_replied', '{}')`
      );
      yield* database.run(
        sql`INSERT INTO trace_request_parts (kind, task, hash, content, last_used_at) VALUES ('system', 'reply', 'hash', 'text', '2026-01-01T00:00:00.000Z')`
      );
      yield* database.run(
        sql`INSERT INTO trace_request_part_uses (trace_sequence, kind, task, hash) VALUES (1, 'system', 'reply', 'hash')`
      );
    }).pipe(
      Effect.provide(
        AgentStorage.layer(storage, { migrations: migrationsBefore }).pipe(
          Layer.orDie
        )
      )
    )
  );

const migrate = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    AgentStorage.pipe(
      Effect.asVoid,
      Effect.provide(AgentStorage.layer(storage).pipe(Layer.orDie))
    )
  );

describe("The Trigger migration", () => {
  it("keeps the Traces with their request parts, and Traces stay append-only", async () => {
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(await addOwner(581_802))
    );

    await runInDurableObject(agent, async (_instance, state) => {
      await seededBefore(state.storage);
      await migrate(state.storage);

      expect(
        state.storage.sql
          .exec("SELECT trace_sequence, hash FROM trace_request_part_uses")
          .toArray()
      ).toEqual([{ trace_sequence: 1, hash: "hash" }]);
      expect(() =>
        state.storage.sql.exec("UPDATE turn_traces SET record = 'x'")
      ).toThrow("append-only");
    });
  });
});
