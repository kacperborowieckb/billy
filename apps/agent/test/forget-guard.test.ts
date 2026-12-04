import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import {
  closeForgetGuard,
  openForgetGuard,
} from "../src/forget/forget-guard.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const migrate = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.void.pipe(
      Effect.provide(AgentStorage.layer(storage).pipe(Layer.orDie))
    )
  );

const recentTime = new Date().toISOString();
const oldTime = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();

const seedStores = (sql: SqlStorage) => {
  sql.exec(
    `INSERT INTO journal_entries (owner_id, recorded_at, kind, event_id, record) VALUES ('owner', '${recentTime}', 'NoteCaptured', 'event', '{"text":"secret"}')`
  );
  sql.exec(
    `INSERT INTO turn_traces (owner_id, recorded_at, event_id, result, record) VALUES ('owner', '${recentTime}', 'recent-turn', 'model_replied', '{}')`
  );
  sql.exec(
    `INSERT INTO turn_traces (owner_id, recorded_at, event_id, result, record) VALUES ('owner', '${oldTime}', 'old-turn', 'model_replied', '{}')`
  );
};

const openGuard = (sql: SqlStorage) =>
  sql.exec(
    `INSERT INTO forget_guard (slot, forget_id, approval_id, opened_at) VALUES (0, 'forget', 'approval', '${recentTime}')`
  );

const countOf = (sql: SqlStorage, table: string) =>
  sql.exec<{ total: number }>(`SELECT count(*) AS total FROM ${table}`).one()
    .total;

const aborts = (sql: SqlStorage, statement: string) => {
  try {
    sql.exec(statement);
  } catch (error) {
    return String(error);
  }
  return "no abort";
};

const withFreshStores = async (
  telegramUserId: number,
  body: (sql: SqlStorage) => void | Promise<void>
) => {
  const ownerId = await addOwner(telegramUserId);
  const agent = await personalAgentFor(
    env.PERSONAL_AGENT,
    OwnerIdSchema.make(ownerId)
  );
  await runInDurableObject(agent, async (_instance, state) => {
    await migrate(state.storage);
    seedStores(state.storage.sql);
    await body(state.storage.sql);
  });
};

const journalUpdates = [
  "UPDATE journal_entries SET kind = 'edited'",
  "UPDATE journal_entries SET owner_id = 'other'",
  "UPDATE journal_entries SET recorded_at = '2020-01-01T00:00:00.000Z'",
  "UPDATE journal_entries SET event_id = 'other'",
  "UPDATE journal_entries SET sequence = sequence + 1000",
];

describe("the Forget guard", () => {
  describe("with no guard row", () => {
    it("aborts every Journal UPDATE and DELETE", async () => {
      await withFreshStores(7501, (sql) => {
        for (const statement of [
          ...journalUpdates,
          "UPDATE journal_entries SET record = '{}'",
          "DELETE FROM journal_entries",
        ]) {
          expect(aborts(sql, statement)).toContain(
            "The Journal is append-only"
          );
        }
      });
    });

    it("aborts every Trace UPDATE and the DELETE of a Trace newer than the floor, and retention still deletes an old Trace", async () => {
      await withFreshStores(7502, (sql) => {
        expect(aborts(sql, "UPDATE turn_traces SET record = '{}'")).toContain(
          "Traces are append-only"
        );
        expect(
          aborts(sql, "DELETE FROM turn_traces WHERE event_id = 'recent-turn'")
        ).toContain("Traces newer than the retention floor");
        expect(
          aborts(
            sql,
            `DELETE FROM turn_traces WHERE recorded_at <= '${oldTime}'`
          )
        ).toBe("no abort");
        expect(countOf(sql, "turn_traces")).toBe(1);
      });
    });
  });

  describe("with a guard row", () => {
    it("allows an UPDATE of the Journal record only", async () => {
      await withFreshStores(7503, (sql) => {
        openGuard(sql);
        for (const statement of [
          ...journalUpdates,
          "DELETE FROM journal_entries",
        ]) {
          expect(aborts(sql, statement)).toContain(
            "The Journal is append-only"
          );
        }
        expect(
          aborts(
            sql,
            `UPDATE journal_entries SET record = '{"text":"Forgotten"}'`
          )
        ).toBe("no abort");
        expect(
          sql
            .exec<{ record: string }>("SELECT record FROM journal_entries")
            .one().record
        ).toBe('{"text":"Forgotten"}');
      });
    });

    it("allows the DELETE of a Trace newer than the floor, and still aborts every Trace UPDATE", async () => {
      await withFreshStores(7504, (sql) => {
        openGuard(sql);
        expect(aborts(sql, "UPDATE turn_traces SET record = '{}'")).toContain(
          "Traces are append-only"
        );
        expect(
          aborts(sql, "DELETE FROM turn_traces WHERE event_id = 'recent-turn'")
        ).toBe("no abort");
        expect(countOf(sql, "turn_traces")).toBe(1);
      });
    });

    it("keeps one row at most", async () => {
      await withFreshStores(7505, (sql) => {
        openGuard(sql);
        expect(
          aborts(
            sql,
            `INSERT INTO forget_guard (slot, forget_id, approval_id, opened_at) VALUES (1, 'other', 'approval', '${recentTime}')`
          )
        ).toContain("CHECK");
      });
    });
  });

  it("opens and closes through the executor functions, and the stores are locked again after the close", async () => {
    const ownerId = await addOwner(7506);
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(ownerId)
    );
    await runInDurableObject(agent, async (instance, state) => {
      const { sql } = state.storage;
      await migrate(state.storage);
      seedStores(sql);

      await instance.runtime.runPromise(
        openForgetGuard({ forgetId: "forget", approvalId: "approval" })
      );
      expect(countOf(sql, "forget_guard")).toBe(1);
      await instance.runtime.runPromise(closeForgetGuard());

      expect(countOf(sql, "forget_guard")).toBe(0);
      expect(
        aborts(sql, "DELETE FROM turn_traces WHERE event_id = 'recent-turn'")
      ).toContain("Traces newer than the retention floor");
      expect(aborts(sql, "UPDATE journal_entries SET record = '{}'")).toContain(
        "The Journal is append-only"
      );
    });
  });
});

describe("the table mcp_read_ids", () => {
  it("has an event_id column that is empty for a row from before the migration", async () => {
    await withFreshStores(7507, (sql) => {
      sql.exec(
        "INSERT INTO mcp_read_ids (catalog_id, result_id) VALUES ('notion', 'page-1')"
      );
      expect(
        sql
          .exec<{ event_id: string | null }>(
            "SELECT event_id FROM mcp_read_ids"
          )
          .one().event_id
      ).toBeNull();
    });
  });
});
