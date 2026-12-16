import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const nightReviewMigration = "_night_review";

const addedAt = Object.keys(personalAgentMigrations.migrations).find((name) =>
  name.endsWith(nightReviewMigration)
);

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < (addedAt ?? "")
  )
);

const at = "'2026-01-01T00:00:00.000Z'";

const earlierRows = [
  `INSERT INTO inbox_events (event_id, sequence, kind, channel, channel_update_id, conversation_id, channel_message_id, text, sent_at, received_at, state) VALUES ('old-message', 41, 'OwnerMessage', 'telegram', '1', '1', '1', 'My dog is Rex', ${at}, ${at}, 'done')`,
  `INSERT INTO notes (note_id, owner_id, text, source_event_id, source_channel, source_conversation_id, source_channel_message_id, trust_level, text_hash, captured_at, last_checked_at) VALUES ('note-a', 'owner', 'note-a', 'note-a', 'telegram', '1', '1', 'owner', 'note-a', ${at}, ${at})`,
  `INSERT INTO schedules (schedule_id, owner_id, action, set_by, text, prompt_origin, next_due_at, state, source_event_id, request_key, created_at, changed_at) VALUES ('follow-up', 'owner', 'run_prompt', 'agent', 'Check note-a', 'code', '2100-01-01T08:00:00.000Z', 'active', 'event-a', 'key-a', ${at}, ${at})`,
  "INSERT INTO schedule_open_loops (schedule_id, note_id) VALUES ('follow-up', 'note-a')",
  `INSERT INTO turn_traces (sequence, owner_id, recorded_at, event_id, result, record) VALUES (7, 'owner', ${at}, 'old-message', 'model_replied', '{}')`,
  `INSERT INTO trace_request_parts (kind, task, hash, content, last_used_at) VALUES ('system', 'reply', 'hash-a', 'text', ${at})`,
  "INSERT INTO trace_request_part_uses (trace_sequence, kind, task, hash) VALUES (7, 'system', 'reply', 'hash-a')",
  `INSERT INTO proactive_messages (event_id, sent_message_id, open_loop_ids, outcome, planned_at, sent_at, window_ends_at) VALUES ('old-brief', '1', '[]', 'ignored', ${at}, ${at}, ${at})`,
];

const seedBefore = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.gen(function* seedEffect() {
      const { database } = yield* AgentStorage;
      for (const statement of earlierRows) {
        yield* database.run(sql.raw(statement));
      }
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

describe("the Night Review migration", () => {
  it("starts the message cursor after the newest earlier message and keeps each rebuilt row with its links and triggers", async () => {
    const ownerId = await addOwner(955_101);
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(ownerId)
    );

    const result = await runInDurableObject(agent, async (_instance, state) => {
      await seedBefore(state.storage);
      await migratedFully(state.storage);
      const read = (query: string) => state.storage.sql.exec(query).toArray();
      state.storage.sql.exec(
        `INSERT INTO turn_traces (owner_id, recorded_at, event_id, result, record) VALUES ('owner', ${at}, 'night', 'night_review_ran', '{}')`
      );
      return {
        cursor: read(
          "SELECT step, cursor FROM night_review_steps ORDER BY step"
        ),
        schedules: read("SELECT schedule_id, action FROM schedules"),
        links: read("SELECT schedule_id, note_id FROM schedule_open_loops"),
        traces: read(
          "SELECT sequence, event_id FROM turn_traces ORDER BY sequence"
        ),
        partUses: read("SELECT trace_sequence FROM trace_request_part_uses"),
        proactive: read(
          "SELECT event_id, outcome, outcome_label, kind FROM proactive_messages"
        ),
        triggers: read(
          "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name IN ('schedules', 'turn_traces', 'proactive_messages') ORDER BY name"
        ),
      };
    });

    expect(result).toEqual({
      cursor: [
        { step: "goal_help", cursor: '{"windowEndsAt":"","helpId":""}' },
        {
          step: "goals",
          cursor:
            '{"messages":41,"factsAddedThrough":"","routineNumbersHash":""}',
        },
        { step: "habits", cursor: '{"windowEndsAt":"","eventId":""}' },
        { step: "memory", cursor: '{"messages":41}' },
        { step: "outcomes", cursor: '{"windowEndsAt":"","eventId":""}' },
      ],
      proactive: [
        {
          event_id: "old-brief",
          outcome: "ignored",
          outcome_label: null,
          kind: null,
        },
      ],
      schedules: [{ schedule_id: "follow-up", action: "run_prompt" }],
      links: [{ schedule_id: "follow-up", note_id: "note-a" }],
      traces: [
        { sequence: 7, event_id: "old-message" },
        { sequence: 8, event_id: "night" },
      ],
      partUses: [{ trace_sequence: 7 }],
      triggers: [
        { name: "file_text_read_in_proactive" },
        { name: "schedules_changed_code_prompt" },
        { name: "turn_traces_no_recent_delete" },
        { name: "turn_traces_no_update" },
      ],
    });
  });
});
