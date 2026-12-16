import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, inject, it } from "vitest";

import { Files } from "../src/file/files.ts";
import { hubKeyPrefixes } from "../src/mcp/hub-key-prefixes.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { personalAgentKeyPrefixes } from "../src/personal-agent/personal-agent-key-prefixes.ts";
import type {
  Database,
  KeyValueStore,
  Store,
} from "../src/storage-manifest/storage-entry.ts";
import { storageManifestProblems } from "../src/storage-manifest/storage-manifest-problems.ts";
import { storageManifest } from "../src/storage-manifest/storage-manifest.ts";
import { resetFakes } from "./fakes.ts";
import { keptPhoto } from "./kept-files.ts";
import { agentOf, connectedOwner, hubOf } from "./mcp-oauth-flow.ts";

const tableNamesQuery = `
  SELECT name, sql FROM sqlite_master
  WHERE type = 'table' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
  ORDER BY name`;

const fts5ShadowSuffixes = ["data", "idx", "content", "docsize", "config"];

const withoutShadowTables = (
  tables: readonly { readonly name: string; readonly sql: string | null }[]
) => {
  const shadows = new Set(
    tables
      .filter(({ sql }) => sql?.startsWith("CREATE VIRTUAL TABLE") === true)
      .flatMap(({ name }) =>
        fts5ShadowSuffixes.map((suffix) => `${name}_${suffix}`)
      )
  );
  return tables.map(({ name }) => name).filter((name) => !shadows.has(name));
};

const tableStores = (database: Database, names: readonly string[]): Store[] =>
  names.map((name) => ({ kind: "table", database, name }));

const tablesInDurableObject = (storage: SqlStorage) =>
  withoutShadowTables(
    storage
      .exec<{ name: string; sql: string | null }>(tableNamesQuery)
      .toArray()
  );

const keysOf = async (storage: DurableObjectStorage) => {
  const stored = await storage.list();
  return [...stored.keys()];
};

const keyPrefixOf = (key: string) => key.slice(0, key.indexOf(":") + 1);

const keyPrefixStores = (
  durableObject: KeyValueStore,
  keys: readonly string[],
  registered: readonly string[]
): Store[] =>
  [
    ...new Set([
      ...registered,
      ...keys
        .filter((key) => !registered.some((prefix) => key.startsWith(prefix)))
        .map(keyPrefixOf),
    ]),
  ].map((prefix) => ({ kind: "key-prefix", durableObject, prefix }));

const ownerKey = /^owners\/[^/]+\/(?<area>[^/]+)\//u;

const objectPrefixOf = (key: string) => {
  const area = ownerKey.exec(key)?.groups?.["area"];
  return area === undefined ? key : `owners/{ownerId}/${area}/`;
};

const objectStores = async (ownerId: string): Promise<Store[]> => {
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Files.pipe(Effect.flatMap((files) => files.keep(keptPhoto)))
    )
  );
  const { objects } = await env.FILES.list();
  return [...new Set(objects.map(({ key }) => objectPrefixOf(key)))].map(
    (prefix) => ({ kind: "r2-prefix", binding: "FILES", prefix })
  );
};

const foundStores = async () => {
  const { ownerId } = await connectedOwner();
  const agentStub = await agentOf(ownerId);
  const agent = await runInDurableObject(
    agentStub,
    async (_instance, state) => {
      await Effect.runPromise(
        AgentStorage.pipe(Effect.provide(AgentStorage.layer(state.storage)))
      );
      return {
        tables: tablesInDurableObject(state.storage.sql),
        keys: await keysOf(state.storage),
      };
    }
  );
  const hub = await runInDurableObject(
    hubOf(ownerId),
    async (_instance, state) => ({
      tables: tablesInDurableObject(state.storage.sql),
      keys: await keysOf(state.storage),
    })
  );
  const directory = await env.DIRECTORY.prepare(tableNamesQuery).all<{
    name: string;
    sql: string | null;
  }>();
  return [
    ...tableStores("personal-agent", agent.tables),
    ...tableStores("mcp-hub", hub.tables),
    ...tableStores("directory", withoutShadowTables(directory.results)),
    ...keyPrefixStores(
      "personal-agent",
      agent.keys,
      Object.values(personalAgentKeyPrefixes)
    ),
    ...keyPrefixStores("mcp-hub", hub.keys, Object.values(hubKeyPrefixes)),
    ...(await objectStores(ownerId)),
    ...inject("bindingNames").map((name): Store => ({ kind: "binding", name })),
  ];
};

describe("The storage manifest", () => {
  beforeEach(() => {
    resetFakes();
  });

  it("has an entry for each table, key prefix, and binding that exists, and a store for each entry", async () => {
    const stores = await foundStores();

    expect(storageManifestProblems(storageManifest, stores)).toEqual([]);
  });
});
