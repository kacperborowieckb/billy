import {
  applyD1Migrations,
  env,
  listDurableObjectIds,
  reset,
  runInDurableObject,
} from "cloudflare:test";
import { afterEach, beforeAll, inject } from "vitest";

import { takeUndecodedToolCalls } from "./fakes.ts";

const ownersInTheDirectory = async () => {
  const row = await env.DIRECTORY.prepare(
    "SELECT count(*) AS owners FROM owners"
  ).first<{ owners: number }>();
  return row?.owners ?? 0;
};

const directoryHasTables = async () => {
  const row = await env.DIRECTORY.prepare(
    "SELECT count(*) AS tables FROM sqlite_master WHERE type = 'table'"
  ).first<{ tables: number }>();
  return (row?.tables ?? 0) > 0;
};

const wakeAll = async (namespace: DurableObjectNamespace) => {
  const ids = await listDurableObjectIds(namespace);
  await Promise.allSettled(
    ids.map((id) =>
      runInDurableObject(namespace.get(id), (_, state) => state.id)
    )
  );
};

const wakeEveryDurableObject = async () => {
  await directoryHasTables();
  await wakeAll(env.PERSONAL_AGENT);
  await wakeAll(env.MCP_HUB);
};

await wakeEveryDurableObject();
await reset();
await applyD1Migrations(env.DIRECTORY, inject("directoryMigrations"));

beforeAll(async () => {
  const owners = await ownersInTheDirectory();
  if (owners > 0) {
    throw new Error(
      `${owners} Owners of an earlier test file are still in the Directory. Their due work can send into this file.`
    );
  }
});

afterEach(() => {
  const tools = takeUndecodedToolCalls();
  if (tools.length > 0) {
    throw new Error(
      `A scripted tool call did not decode: ${tools.join(", ")}. Fix its input, or set refusedInput: true when the test scripts that failure on purpose.`
    );
  }
});
