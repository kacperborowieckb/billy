import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const profileSourceMigration = "20261201085311_profile_entry_source";

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < profileSourceMigration
  )
);

const seededBefore = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.gen(function* seedEffect() {
      const { database } = yield* AgentStorage;
      yield* database.run(
        sql`INSERT INTO profile_entries (entry_id, owner_id, kind, text, source_event_id, added_at) VALUES ('fact', 'owner', 'fact', 'Lives in Warsaw', 'event-1', '2026-01-01T00:00:00.000Z'), ('rule', 'owner', 'style_rule', 'Answer in French', 'event-2', '2026-01-02T00:00:00.000Z')`
      );
    }).pipe(
      Effect.provide(
        AgentStorage.layer(storage, { migrations: migrationsBefore }).pipe(
          Layer.orDie
        )
      )
    )
  );

const migratedFully = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.void.pipe(
      Effect.provide(AgentStorage.layer(storage).pipe(Layer.orDie))
    )
  );

describe("the Profile source migration", () => {
  it("keeps every stored Profile entry and gives it the source owner", async () => {
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(await addOwner(8891))
    );

    const { before, after } = await runInDurableObject(
      agent,
      async (_instance, state) => {
        const rowsNow = () =>
          state.storage.sql
            .exec("SELECT * FROM profile_entries ORDER BY entry_id")
            .toArray();
        await seededBefore(state.storage);
        const seeded = rowsNow();
        await migratedFully(state.storage);
        return { before: seeded, after: rowsNow() };
      }
    );

    expect(before).toHaveLength(2);
    expect(after).toEqual(before.map((row) => ({ ...row, source: "owner" })));
  });
});
