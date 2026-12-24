import { runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { expect, it } from "vitest";

import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { agentOf } from "./forget-test-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < "20261224110808"
  )
);

const undoInsert = (callId: string, tag: string, ownerLine: string) =>
  `INSERT INTO receipt_undos (event_id, tool_call_id, inverse, listed, owner_line, recorded_at) VALUES ('old', '${callId}', '{"_tag":"${tag}"}', 1, '${ownerLine}', '2026-12-20T10:00:00.000Z')`;

const rowsBefore = [
  undoInsert("queued", "ReverseServiceChange", "Added: create Wire money"),
  undoInsert("direct", "ReverseServiceChange", "Done: 1 change in Calendar"),
  undoInsert("local", "RemoveNote", "Kept a Note"),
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

it("takes the text of a service out of the undo line of an earlier queued change", async () => {
  const agent = await agentOf(await addOwner(1_154_301));

  await runInDurableObject(agent, async (_instance, state) => {
    await inStorage(state.storage, seed, { migrations: migrationsBefore });
    await inStorage(state.storage, AgentStorage);

    expect(
      state.storage.sql
        .exec("SELECT owner_line FROM receipt_undos ORDER BY sequence")
        .toArray()
        .map(({ owner_line: ownerLine }) => ownerLine)
    ).toEqual([
      "Done: 1 change in a connected service",
      "Done: 1 change in Calendar",
      "Kept a Note",
    ]);
  });
});
