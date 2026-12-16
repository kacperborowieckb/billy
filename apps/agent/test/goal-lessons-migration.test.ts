import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const addedAt = Object.keys(personalAgentMigrations.migrations).find((name) =>
  name.endsWith("_goal_lessons")
);

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < (addedAt ?? "")
  )
);

const at = "2026-12-16T10:00:00.000Z";

const help = {
  help_id: "research",
  goal_plan_id: "plan",
  look_event_id: "look-with-job",
  kind: "result",
  text: "a first run\nhttps://found.example/1",
  result: "the whole answer",
  trust_level: "untrusted",
  source_ids: '["plan"]',
  urgent: 0,
  created_at: at,
  message_event_id: "brief",
  told_at: at,
  answer: "shown",
  answer_event_id: "press",
  outcome: "answered",
  settled_at: at,
};

const valueOf = (value: string | number | null) =>
  typeof value === "string" ? `'${value}'` : String(value);

const insertOf = (
  table: string,
  row: Readonly<Record<string, string | number | null>>
) =>
  `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(valueOf).join(", ")})`;

const earlierRows = [
  insertOf("quiet_looks", {
    event_id: "look-with-job",
    started_at: at,
    result: "job_started",
  }),
  insertOf("quiet_looks", {
    event_id: "look-with-help",
    started_at: at,
    result: "help",
  }),
  insertOf("goal_helps", help),
  insertOf("goal_helps", {
    ...help,
    help_id: "draft",
    text: "your letter is ready",
  }),
  insertOf("goal_helps", {
    ...help,
    help_id: "watch",
    kind: "watch",
    trigger_id: "watch-old",
  }),
  insertOf("goal_helps", {
    ...help,
    help_id: "of-a-look",
    look_event_id: "look-with-help",
  }),
  insertOf("goal_plans", {
    goal_plan_id: "plan",
    owner_id: "owner",
    goal: "run",
    why: "why",
    done_when: "done",
    next_step: "next",
    billy_can: "can",
    notes_trust_level: "owner",
    routine_ids: "[]",
    profile_entry_ids: "[]",
    source_event_id: "message",
    state: "active",
    version: 3,
    created_at: at,
    changed_at: at,
    web_search: "refused",
  }),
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

describe("the migration for goal lessons", () => {
  it("names the kind of earlier self-started help, keeps every row, and starts with no label and no rule", async () => {
    const ownerId = await addOwner(1_020_901);
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(ownerId)
    );

    const result = await runInDurableObject(agent, async (_instance, state) => {
      await seedBefore(state.storage);
      await migratedFully(state.storage);
      const read = (query: string) => state.storage.sql.exec(query).toArray();
      return {
        kinds: read(
          "SELECT help_id, self_started_kind, label, labelled_at, trigger_id FROM goal_helps ORDER BY help_id"
        ),
        kept: read("SELECT * FROM goal_helps WHERE help_id = 'research'"),
        plans: read(
          "SELECT goal_plan_id, version, web_search, help_rules FROM goal_plans"
        ),
        step: read(
          "SELECT cursor, failed_nights FROM night_review_steps WHERE step = 'goal_help'"
        ),
      };
    });

    const notLabelled = { label: null, labelled_at: null, trigger_id: null };
    expect(result).toMatchObject({
      kinds: [
        { help_id: "draft", self_started_kind: "draft", ...notLabelled },
        { help_id: "of-a-look", self_started_kind: null, ...notLabelled },
        { help_id: "research", self_started_kind: "research", ...notLabelled },
        {
          help_id: "watch",
          self_started_kind: "watch",
          ...notLabelled,
          trigger_id: "watch-old",
        },
      ],
      kept: [help],
      plans: [
        {
          goal_plan_id: "plan",
          version: 3,
          web_search: "refused",
          help_rules: "[]",
        },
      ],
      step: [{ cursor: '{"windowEndsAt":"","helpId":""}', failed_nights: 0 }],
    });
  });
});
