import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const channelSeamMigration = "20261204154334_channel_seam";

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < channelSeamMigration
  )
);

const seededBefore = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.gen(function* seedEffect() {
      const { database } = yield* AgentStorage;
      yield* database.run(
        sql`INSERT INTO pending_approvals (pending_approval_id, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, trust_level, state, created_at, expires_at, channel_message_id, origin) VALUES ('shown', 1, 'turn', 'call-1', 'send_text', '{"a":1}', 'Send', 'owner', 'pending', '2026-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z', '7', '{"_tag":"OwnerMessageBurst"}')`
      );
      yield* database.run(
        sql`INSERT INTO pending_approvals (pending_approval_id, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, trust_level, state, created_at, expires_at, origin) VALUES ('draft', 2, 'turn', 'call-2', 'send_text', '{"a":2}', 'Send', 'owner', 'draft', '2026-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z', '{"_tag":"OwnerMessageBurst"}')`
      );
      yield* database.run(
        sql`INSERT INTO owner_channel_conversations (slot, channel, conversation_id, recorded_at, newest_message_id, latest_owner_sent_at) VALUES (0, 'telegram', '4242', '2026-01-01T00:00:00.000Z', '9', '2026-01-01T00:00:00.000Z')`
      );
    }).pipe(
      Effect.provide(
        AgentStorage.layer(storage, { migrations: migrationsBefore }).pipe(
          Layer.orDie
        )
      )
    )
  );

const migrated = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    AgentStorage.pipe(
      Effect.asVoid,
      Effect.provide(AgentStorage.layer(storage).pipe(Layer.orDie))
    )
  );

describe("the Channel seam migration", () => {
  it("reads each stored Pending Approval as shown in Telegram and keeps the Owner Channel Conversation as the Telegram record", async () => {
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(await addOwner(100_801))
    );

    const result = await runInDurableObject(agent, async (_instance, state) => {
      await seededBefore(state.storage);
      await migrated(state.storage);
      return {
        approvals: state.storage.sql
          .exec(
            "SELECT pending_approval_id, channel, channel_message_id FROM pending_approvals ORDER BY position"
          )
          .toArray(),
        conversations: state.storage.sql
          .exec(
            "SELECT channel, conversation_id, newest_message_id FROM owner_channel_conversations"
          )
          .toArray(),
      };
    });

    expect(result.approvals).toEqual([
      {
        pending_approval_id: "shown",
        channel: "telegram",
        channel_message_id: "7",
      },
      {
        pending_approval_id: "draft",
        channel: "telegram",
        channel_message_id: null,
      },
    ]);
    expect(result.conversations).toEqual([
      { channel: "telegram", conversation_id: "4242", newest_message_id: "9" },
    ]);
  });
});
