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
  name.endsWith("_goal_watches")
);

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < (addedAt ?? "")
  )
);

const at = "2026-12-16T10:00:00.000Z";

const toldHelp = {
  help_id: "told",
  goal_plan_id: "plan",
  look_event_id: "look",
  kind: "result",
  text: "a first run",
  result: "the whole answer",
  calendar_event: '{"title":"Run"}',
  trust_level: "untrusted",
  source_ids: '["plan"]',
  urgent: 1,
  created_at: at,
  message_event_id: "brief",
  told_at: at,
  answer: "shown",
  answer_event_id: "press",
  outcome: "answered",
  settled_at: at,
};

const waitingHelp = {
  ...toldHelp,
  help_id: "waiting",
  kind: "web_search",
  result: null,
  calendar_event: null,
  urgent: 0,
  message_event_id: null,
  told_at: null,
  answer: null,
  answer_event_id: null,
  outcome: null,
  settled_at: null,
};

const notLabelled = {
  self_started_kind: null,
  label: null,
  labelled_at: null,
};

const valueOf = (value: string | number | null) =>
  typeof value === "string" ? `'${value}'` : String(value);

const insertOf = (
  table: string,
  row: Readonly<Record<string, string | number | null>>
) =>
  `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(valueOf).join(", ")})`;

const earlierRows = [
  insertOf("goal_helps", toldHelp),
  insertOf("goal_helps", waitingHelp),
  insertOf("triggers", {
    trigger_id: "watch-old",
    owner_id: "owner",
    state: "active",
    version: 1,
    trust_level: "owner",
    source_event_id: "message",
    created_at: at,
    watched_tracker_ids: "[]",
    watches_notes: 0,
    watches_file_extracts: 0,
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

describe("the migration for suggested watches", () => {
  it("keeps each Goal Help and watch, and then takes a suggested watch", async () => {
    const ownerId = await addOwner(1_019_201);
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(ownerId)
    );

    const result = await runInDurableObject(agent, async (_instance, state) => {
      await seedBefore(state.storage);
      await migratedFully(state.storage);
      const read = (query: string) => state.storage.sql.exec(query).toArray();
      const helps = read("SELECT * FROM goal_helps ORDER BY help_id");
      state.storage.sql.exec(
        insertOf("goal_helps", {
          ...waitingHelp,
          help_id: "suggested",
          kind: "watch",
          trigger_id: "watch-new",
        })
      );
      return {
        helps,
        watches: read("SELECT trigger_id, state, goal_plan_id FROM triggers"),
        suggested: read("SELECT help_id FROM goal_helps WHERE kind = 'watch'"),
        indexes: read(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'goal_helps' AND sql IS NOT NULL ORDER BY name"
        ),
      };
    });

    expect(result).toEqual({
      helps: [
        { ...toldHelp, trigger_id: null, ...notLabelled },
        { ...waitingHelp, trigger_id: null, ...notLabelled },
      ],
      watches: [
        { trigger_id: "watch-old", state: "active", goal_plan_id: null },
      ],
      suggested: [{ help_id: "suggested" }],
      indexes: [
        { name: "goal_helps_goal_plan" },
        { name: "goal_helps_message" },
      ],
    });
  });
});
