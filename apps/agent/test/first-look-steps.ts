import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { expect, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { Journal } from "../src/journal/journal.ts";
import { McpConnections } from "../src/mcp/mcp-connections.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import type { Schedules } from "../src/schedule/schedules.ts";
import { agentOf, hubOf, journalOf } from "./mcp-oauth-flow.ts";

export const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<
    A,
    E,
    Journal | McpConnections | OwnerPreferences | Schedules
  >
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

export const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

export const connect = async (
  ownerId: string,
  catalogId: string,
  completionId: string = crypto.randomUUID()
) => {
  await hubOf(ownerId).addConnection(
    catalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );
  const tools = await inAgent(
    ownerId,
    McpConnections.pipe(
      Effect.flatMap((connections) => connections.tools(catalogId))
    )
  );
  await runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec(
      "DELETE FROM mcp_connections WHERE catalog_id = ?",
      catalogId
    )
  );
  const agent = await agentOf(ownerId);
  await agent.receiveMcpConnected({
    catalogId,
    tools,
    accountLabel: undefined,
    completionId,
  });
};

export const looksOf = (ownerId: string) =>
  rowsOf<{ text: string; state: string }>(
    ownerId,
    "SELECT text, state FROM schedules WHERE action = 'first_look'"
  );

export const makeTheLookDue = async (ownerId: string) => {
  await runInDurableObject(await agentOf(ownerId), async (instance, state) => {
    state.storage.sql.exec(
      "UPDATE schedules SET next_due_at = ? WHERE action = 'first_look' AND state = 'active'",
      DateTime.formatIso(
        DateTime.subtract(DateTime.nowUnsafe(), { seconds: 1 })
      )
    );
    await instance.fireDueSchedules();
  });
};

export const endedLooksOf = async (ownerId: string) => {
  const records = await journalOf(ownerId);
  return records.filter(({ _tag }) => _tag === "FirstLookEnded");
};

export const theLookEnds = async (ownerId: string, times = 1) => {
  await vi.waitFor(
    async () => {
      expect(await endedLooksOf(ownerId)).toHaveLength(times);
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([]);
    },
    { timeout: 10_000 }
  );
};
