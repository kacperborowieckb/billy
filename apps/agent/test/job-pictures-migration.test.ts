import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const jobPicturesMigration = "_job_pictures";

const addedAt = Object.keys(personalAgentMigrations.migrations).find((name) =>
  name.endsWith(jobPicturesMigration)
);

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < (addedAt ?? "")
  )
);

const at = "2026-12-20T10:00:00.000Z";

const jobInsert = (jobId: string, status: string) =>
  `INSERT INTO background_jobs (job_id, owner_id, origin, status, workflow_instance_id, start_event_id, trust_level, source_connections, got_untrusted_file_text, may_hold_private_text, steps_done, started_at) VALUES ('${jobId}', 'owner', 'owner_message', '${status}', '${jobId}', '${jobId}', 'untrusted', '[]', 0, 0, 1, '${at}')`;

const photoInsert = (jobId: string, number: number, caption: string) =>
  `INSERT INTO files (file_id, owner_id, kind, media_type, byte_size, name, source_event_id, origin, trust_level, version, extract_state, extract, created_at, job_id) VALUES ('${jobId}-${number}', 'owner', 'photo', 'image/jpeg', 4, 'Screenshot', '${jobId}:${number}:browser:call', 'background_job', 'untrusted', 1, 'done', '${caption}', '2026-12-20T10:0${number}:00.000Z', '${jobId}')`;

const messageInsert = (jobId: string, kind: string) =>
  `INSERT INTO background_job_messages (message_id, job_id, kind, text, trust_level, send_at, state) VALUES ('${jobId}-message', '${jobId}', '${kind}', 'It is "done".', 'untrusted', '${at}', 'waiting')`;

const flats = "https://site.test/flats";

const rowsBefore = [
  jobInsert("running", "running"),
  jobInsert("ended", "done"),
  jobInsert("no-picture", "done"),
  photoInsert("running", 1, `Source: ${flats}`),
  photoInsert("running", 2, `I stopped here. Continue yourself: ${flats}/2`),
  photoInsert("ended", 1, `Source: ${flats}`),
  photoInsert("ended", 2, `Source: ${flats}/2`),
  messageInsert("running", "cards"),
  messageInsert("ended", "result"),
  messageInsert("no-picture", "result"),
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

describe("the migration of the job pictures", () => {
  it("keeps the pictures of running jobs and of results that wait", async () => {
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(await addOwner(1_087_301))
    );

    await runInDurableObject(agent, async (_instance, state) => {
      const read = (query: string) => state.storage.sql.exec(query).toArray();
      await inStorage(state.storage, seed, { migrations: migrationsBefore });

      await inStorage(state.storage, AgentStorage);

      expect(
        read("SELECT * FROM background_job_pictures ORDER BY picture_number")
      ).toEqual([
        {
          job_id: "running",
          picture_number: 1,
          taken_in_event_id: "running:1",
          file_id: "running-1",
          url: flats,
          caption: `Source: ${flats}`,
          holds_site_text: 1,
          is_sent: 0,
        },
        {
          job_id: "running",
          picture_number: 2,
          taken_in_event_id: "running:2",
          file_id: "running-2",
          url: `${flats}/2`,
          caption: `I stopped here. Continue yourself: ${flats}/2`,
          holds_site_text: 1,
          is_sent: 0,
        },
      ]);
      const itemsOf = (jobId: string) =>
        read(
          `SELECT items FROM background_job_messages WHERE job_id = '${jobId}'`
        ).map(({ items }) =>
          typeof items === "string" ? JSON.parse(items) : items
        );
      expect(itemsOf("ended")).toEqual([
        [
          { text: 'It is "done".' },
          {
            pictures: [{ fileId: "ended-1", caption: `Source: ${flats}` }],
          },
          {
            pictures: [{ fileId: "ended-2", caption: `Source: ${flats}/2` }],
          },
        ],
      ]);
      expect(itemsOf("no-picture")).toEqual([null]);
      expect(itemsOf("running")).toEqual([null]);
    });
  });
});
