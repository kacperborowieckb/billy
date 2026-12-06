import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const coachingMigration = "_coaching_signals";

const addedAt = Object.keys(personalAgentMigrations.migrations).find((name) =>
  name.endsWith(coachingMigration)
);

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < (addedAt ?? "")
  )
);

const seedBefore = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.gen(function* seedEffect() {
      const { database } = yield* AgentStorage;
      yield* database.run(
        sql`INSERT INTO notes (note_id, owner_id, text, source_event_id, source_channel, source_conversation_id, source_channel_message_id, trust_level, text_hash, captured_at, last_checked_at) VALUES ('note-a', 'owner', 'note-a', 'note-a', 'telegram', '1', '1', 'owner', 'note-a', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`
      );
      yield* database.run(
        sql`INSERT INTO schedules (schedule_id, owner_id, action, set_by, text, prompt_origin, next_due_at, state, source_event_id, request_key, created_at, changed_at) VALUES ('follow-up', 'owner', 'run_prompt', 'agent', 'Check note-a', 'code', '2100-01-01T08:00:00.000Z', 'active', 'event-a', 'key-a', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`
      );
      yield* database.run(
        sql`INSERT INTO schedule_open_loops (schedule_id, note_id) VALUES ('follow-up', 'note-a')`
      );
      yield* database.run(
        sql`INSERT INTO owner_preferences (key, value, source, source_event_id, changed_at) VALUES ('time_zone', '"Europe/Warsaw"', 'owner', 'event-a', '2026-01-01T00:00:00.000Z')`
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

describe("the coaching migration", () => {
  it("rebuilds the Schedules for the coach Action and the Owner Preferences for the coaching keys, and keeps each row, the Open Loop links, and the prompt origin trigger", async () => {
    const ownerId = await addOwner(7102);
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(ownerId)
    );

    const result = await runInDurableObject(agent, async (_instance, state) => {
      await seedBefore(state.storage);
      await migratedFully(state.storage);
      const read = (query: string) => state.storage.sql.exec(query).toArray();
      state.storage.sql.exec(
        "INSERT INTO schedules (schedule_id, owner_id, action, set_by, text, next_due_at, state, source_event_id, request_key, created_at, changed_at) VALUES ('coach', 'owner', 'coach', 'owner', '', '2100-01-01T08:00:00.000Z', 'active', 'event-b', 'key-b', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')"
      );
      state.storage.sql.exec(
        "INSERT INTO owner_preferences (key, value, source, source_event_id, changed_at) VALUES ('coaching_level', '\"strong\"', 'owner', 'event-c', '2026-01-01T00:00:00.000Z')"
      );
      state.storage.sql.exec(
        "UPDATE schedules SET text = 'Check note-a again' WHERE schedule_id = 'follow-up'"
      );
      return {
        schedules: read(
          "SELECT schedule_id, action, prompt_origin FROM schedules ORDER BY schedule_id"
        ),
        links: read("SELECT schedule_id, note_id FROM schedule_open_loops"),
        preferences: read(
          "SELECT key, value FROM owner_preferences ORDER BY key"
        ),
      };
    });

    expect(result).toEqual({
      schedules: [
        {
          schedule_id: "coach",
          action: "coach",
          prompt_origin: "model_text",
        },
        {
          schedule_id: "follow-up",
          action: "run_prompt",
          prompt_origin: "model_text",
        },
      ],
      links: [{ schedule_id: "follow-up", note_id: "note-a" }],
      preferences: [
        { key: "coaching_level", value: '"strong"' },
        { key: "time_zone", value: '"Europe/Warsaw"' },
      ],
    });
  });
});
