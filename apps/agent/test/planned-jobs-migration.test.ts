import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const plannedJobsMigration = "_planned_jobs";

const addedAt = Object.keys(personalAgentMigrations.migrations).find((name) =>
  name.endsWith(plannedJobsMigration)
);

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < (addedAt ?? "")
  )
);

const at = "2026-12-20T10:00:00.000Z";

const scheduleInsert = (scheduleId: string, action: string) =>
  `INSERT INTO schedules (schedule_id, owner_id, action, set_by, text, prompt_origin, next_due_at, state, source_event_id, request_key, created_at, changed_at) VALUES ('${scheduleId}', 'owner', '${action}', 'owner', 'words', 'code', '2100-01-01T08:00:00.000Z', 'active', '${scheduleId}', '${scheduleId}', '${at}', '${at}')`;

const planInsert = (goalPlanId: string, eventId: string) =>
  `INSERT INTO goal_plans (goal_plan_id, owner_id, goal, why, done_when, next_step, billy_can, notes_trust_level, routine_ids, profile_entry_ids, source_event_id, state, version, created_at, changed_at, web_search, help_rules) VALUES ('${goalPlanId}', 'owner', 'goal ${goalPlanId}', 'why', 'done', 'next', 'can', 'owner', '[]', '[]', '${eventId}', 'active', 2, '${at}', '${at}', 'open', '[]')`;

const startedInsert = (goalPlanId: string, eventId: string) =>
  `INSERT INTO journal_entries (owner_id, event_id, kind, recorded_at, record) VALUES ('owner', '${eventId}', 'GoalPlanStarted', '${at}', '{"goalPlanId":"${goalPlanId}"}')`;

const eventInsert = (eventId: string, scheduleId: string) =>
  `INSERT INTO inbox_events (event_id, kind, schedule_id, due_at, received_at, state) VALUES ('${eventId}', 'ScheduleFired', '${scheduleId}', '${at}', '${at}', 'done')`;

const rowsBefore = [
  `INSERT INTO notes (note_id, owner_id, text, source_event_id, source_channel, source_conversation_id, source_channel_message_id, trust_level, text_hash, captured_at, last_checked_at) VALUES ('note', 'owner', 'note', 'note', 'telegram', '1', '1', 'owner', 'note', '${at}', '${at}')`,
  scheduleInsert("follow-up", "run_prompt"),
  scheduleInsert("night", "night_review"),
  "INSERT INTO schedule_open_loops (schedule_id, note_id) VALUES ('follow-up', 'note')",
  eventInsert("night-event", "night"),
  planInsert("of-the-owner", "message"),
  planInsert("of-the-night", "night-event"),
  startedInsert("of-the-owner", "message"),
  startedInsert("of-the-night", "night-event"),
  `INSERT INTO wake_reasons (event_id, subject_kind, subject_id, reason, woke_at) VALUES ('look', 'goal_plan', 'of-the-owner', 'nothing_new', '${at}')`,
];

const inStorage = <Value, Failure>(
  storage: DurableObjectStorage,
  work: Effect.Effect<Value, Failure, AgentStorage>,
  options?: Parameters<typeof AgentStorage.layer>[1]
) =>
  Effect.runPromise(
    work.pipe(
      Effect.provide(AgentStorage.layer(storage, options).pipe(Layer.orDie))
    )
  );

const seed = AgentStorage.pipe(
  Effect.flatMap(({ database }) =>
    Effect.forEach(rowsBefore, (statement) => database.run(sql.raw(statement)))
  )
);

describe("the migration of the Planned Jobs", () => {
  it("keeps the Schedules, their Open Loop links, and the wake reasons, and knows which plans the Night Review started", async () => {
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(await addOwner(1_118_301))
    );

    await runInDurableObject(agent, async (_instance, state) => {
      const read = (query: string) => state.storage.sql.exec(query).toArray();
      const schedulesQuery = "SELECT * FROM schedules ORDER BY schedule_id";
      const planQuery =
        "SELECT goal_plan_id, goal, version, web_search, state FROM goal_plans ORDER BY goal_plan_id";
      await inStorage(state.storage, seed, { migrations: migrationsBefore });
      const schedulesBefore = read(schedulesQuery);
      const plansBefore = read(planQuery);

      await inStorage(state.storage, AgentStorage);

      expect(schedulesBefore.length).toBeGreaterThanOrEqual(2);
      expect(read(schedulesQuery)).toMatchObject(schedulesBefore);
      expect(read(planQuery)).toEqual(plansBefore);
      expect(read("SELECT * FROM schedule_open_loops")).toEqual([
        { schedule_id: "follow-up", note_id: "note" },
      ]);
      expect(read("SELECT subject_id, reason FROM wake_reasons")).toEqual([
        { subject_id: "of-the-owner", reason: "nothing_new" },
      ]);
      expect(
        read(
          "SELECT goal_plan_id, started_by FROM goal_plans ORDER BY goal_plan_id"
        )
      ).toEqual([
        { goal_plan_id: "of-the-night", started_by: "night_review" },
        { goal_plan_id: "of-the-owner", started_by: "owner" },
      ]);
      expect(
        read("SELECT name FROM sqlite_master WHERE name LIKE '%_copy'")
      ).toEqual([]);
    });
  });
});
