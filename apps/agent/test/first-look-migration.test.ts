import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const firstLookMigration = "_first_look";

const addedAt = Object.keys(personalAgentMigrations.migrations).find((name) =>
  name.endsWith(firstLookMigration)
);

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < (addedAt ?? "")
  )
);

const at = "2026-12-20T10:00:00.000Z";

const noteInsert = `INSERT INTO notes (note_id, owner_id, text, source_event_id, source_channel, source_conversation_id, source_channel_message_id, trust_level, text_hash, captured_at, last_checked_at) VALUES ('note-1', 'owner', 'Call the dentist', 'e1', 'telegram', '1', '1', 'owner', 'hash', '${at}', '${at}')`;

const scheduleInsert = (id: string, values: string) =>
  `INSERT INTO schedules (schedule_id, owner_id, source_event_id, request_key, created_at, changed_at, action, set_by, text, prompt_origin, note_id, next_due_at, recurrence, recurrence_time_zone, state) VALUES ('${id}', 'owner', '${id}-event', '${id}-key', '${at}', '${at}', ${values})`;

const daily = '{"_tag":"Daily","time":"08:00"}';

const rowsBefore = [
  noteInsert,
  scheduleInsert(
    "reminder",
    `'send_text', 'owner', 'Call mum', 'model_text', 'note-1', '2027-01-02T08:00:00.000Z', NULL, NULL, 'active'`
  ),
  scheduleInsert(
    "brief",
    `'run_prompt', 'owner', 'The Brief', 'code', NULL, '2026-12-29T07:00:00.000Z', '${daily}', 'Europe/Warsaw', 'active'`
  ),
  scheduleInsert(
    "follow-up",
    `'run_prompt', 'agent', 'Look again', 'code', NULL, '2026-12-30T07:00:00.000Z', NULL, NULL, 'done'`
  ),
  "INSERT INTO schedule_open_loops (schedule_id, note_id) VALUES ('follow-up', 'note-1')",
  `INSERT INTO files (file_id, owner_id, kind, media_type, byte_size, page_count, duration_seconds, name, source_event_id, channel, origin, trust_level, version, extract_state, extract, created_at, job_id) VALUES ('letter', 'owner', 'pdf', 'application/pdf', 90, 3, NULL, 'Letter', 'e2', 'telegram', 'owner_sent', 'owner', 2, 'done', 'The rent rises in March', '${at}', NULL)`,
  `INSERT INTO files (file_id, owner_id, kind, media_type, byte_size, name, source_event_id, origin, trust_level, version, extract_state, created_at, job_id) VALUES ('picture', 'owner', 'photo', 'image/jpeg', 4, 'Screenshot', 'e3', 'background_job', 'untrusted', 1, 'pending', '${at}', 'job-1')`,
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

const storedColumns = {
  schedules:
    "schedule_id, owner_id, source_event_id, request_key, created_at, changed_at, action, set_by, text, prompt_origin, note_id, next_due_at, recurrence, recurrence_time_zone, state",
  schedule_open_loops: "schedule_id, note_id",
  files:
    "file_id, owner_id, kind, media_type, byte_size, page_count, duration_seconds, name, source_event_id, channel, origin, trust_level, version, extract_state, extract, created_at, job_id",
  files_fts: "file_id, name, extract",
};

describe("the migration of the first look", () => {
  it("keeps every stored Schedule, Open Loop link, and file, with their triggers and indexes", async () => {
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(await addOwner(1_291_301))
    );

    await runInDurableObject(agent, async (_instance, state) => {
      const read = (query: string) => state.storage.sql.exec(query).toArray();
      const rows = () =>
        Object.entries(storedColumns).map(([table, columns]) =>
          read(`SELECT ${columns} FROM ${table} ORDER BY 1`)
        );
      const triggersAndIndexes = () =>
        read(
          "SELECT type, name FROM sqlite_master WHERE type IN ('trigger', 'index') AND tbl_name IN ('schedules', 'schedule_open_loops', 'files') ORDER BY name"
        );
      await inStorage(state.storage, seed, { migrations: migrationsBefore });
      const rowsBeforeMigration = rows();
      const namesBeforeMigration = triggersAndIndexes();
      expect(rowsBeforeMigration.map(({ length }) => length)).toEqual([
        3, 1, 2, 2,
      ]);

      await inStorage(state.storage, AgentStorage);

      expect(rows()).toEqual(rowsBeforeMigration);
      expect(triggersAndIndexes()).toEqual(namesBeforeMigration);
      expect(read("PRAGMA foreign_key_check")).toEqual([]);
      state.storage.sql.exec(
        "UPDATE files SET extract = 'The rent falls' WHERE file_id = 'letter'"
      );
      expect(
        read("SELECT file_id FROM files_fts WHERE files_fts MATCH 'falls'")
      ).toEqual([{ file_id: "letter" }]);
    });
  });
});
