import {
  applyD1Migrations,
  env,
  reset,
  runInDurableObject,
} from "cloudflare:test";
import { afterEach, beforeAll, inject } from "vitest";

import { resetFakes, takeUndecodedToolCalls } from "./fakes.ts";

const ownersInTheDirectory = async () => {
  const row = await env.DIRECTORY.prepare(
    "SELECT count(*) AS owners FROM owners"
  ).first<{ owners: number }>();
  return row?.owners ?? 0;
};

const directoryHasOwnersTable = async () => {
  const row = await env.DIRECTORY.prepare(
    "SELECT count(*) AS tables FROM sqlite_master WHERE name = 'owners'"
  ).first<{ tables: number }>();
  return (row?.tables ?? 0) > 0;
};

const ownerIdsInTheDirectory = async () => {
  if (!(await directoryHasOwnersTable())) {
    return [];
  }
  const { results } = await env.DIRECTORY.prepare(
    "SELECT owner_id FROM owners"
  ).all<{ owner_id: string }>();
  return results.map((row) => row.owner_id);
};

const durableObjectsOf = (ownerId: string) => [
  env.PERSONAL_AGENT.getByName(ownerId),
  env.MCP_HUB.getByName(ownerId),
];

const wakeTheObjectsOfEachOwner = async () => {
  const ownerIds = await ownerIdsInTheDirectory();
  await Promise.all(
    ownerIds
      .flatMap(durableObjectsOf)
      .map((stub) => runInDurableObject(stub, (_, state) => state.id))
  );
};

await wakeTheObjectsOfEachOwner();
await reset();
resetFakes();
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
