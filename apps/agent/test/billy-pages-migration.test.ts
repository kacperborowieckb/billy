import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const billyPagesMigration = Object.keys(
  personalAgentMigrations.migrations
).find((name) => name.endsWith("_billy_pages"));

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < (billyPagesMigration ?? "")
  )
);

const migrate = (
  storage: DurableObjectStorage,
  options?: Parameters<typeof AgentStorage.layer>[1]
) =>
  Effect.runPromise(
    AgentStorage.pipe(
      Effect.provide(AgentStorage.layer(storage, options).pipe(Layer.orDie))
    )
  );

const fileInsert = (id: string, name: string) =>
  `INSERT INTO files (file_id, owner_id, kind, media_type, byte_size, name, source_event_id, origin, trust_level, version, extract_state, extract, created_at) VALUES ('${id}', 'owner', 'photo', 'image/jpeg', 4, '${name}', '${id}', 'owner_sent', 'owner', 1, 'done', 'a red falcon', '2026-12-20T10:00:00.000Z')`;

describe("the migration of the pages", () => {
  it("keeps the Files, their search, their index, and their triggers", async () => {
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(await addOwner(1_165_401))
    );

    await runInDurableObject(agent, async (_instance, state) => {
      const read = (query: string) => state.storage.sql.exec(query).toArray();
      await migrate(state.storage, { migrations: migrationsBefore });
      read(fileInsert("before", "Bird"));
      const filesBefore = read("SELECT * FROM files");
      const partsOfFiles =
        "SELECT type, name FROM sqlite_master WHERE tbl_name = 'files' AND name NOT LIKE 'sqlite_%' ORDER BY type, name";
      const partsBefore = read(partsOfFiles);

      await migrate(state.storage);

      expect(read("SELECT * FROM files")).toEqual(filesBefore);
      expect(read(partsOfFiles)).toEqual(partsBefore);
      read(fileInsert("after", "Second bird"));
      expect(
        read(
          "SELECT file_id FROM files_fts WHERE files_fts MATCH 'falcon' ORDER BY file_id"
        )
      ).toEqual([{ file_id: "after" }, { file_id: "before" }]);
    });
  });
});
