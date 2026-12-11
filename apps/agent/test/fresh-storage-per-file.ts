import {
  applyD1Migrations,
  env,
  reset,
  runInDurableObject,
} from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, inject } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  builtObjectNames,
  forgetBuiltObjects,
} from "./built-durable-objects.ts";
import { silenceOwnersSoFar } from "./earlier-owners.ts";
import { resetFakes, takeUndecodedToolCalls } from "./fakes.ts";

const ownersInTheDirectory = async () => {
  const row = await env.DIRECTORY.prepare(
    "SELECT count(*) AS owners FROM owners"
  ).first<{ owners: number }>();
  return row?.owners ?? 0;
};

const wakeTheDirectory = () => env.DIRECTORY.prepare("SELECT 1").first();

const wakePersonalAgent = async (name: string) => {
  const agent = await personalAgentFor(
    env.PERSONAL_AGENT,
    OwnerIdSchema.make(name)
  );
  await runInDurableObject(agent, (_, state) => state.id);
};

const wakeMcpHub = (name: string) =>
  runInDurableObject(env.MCP_HUB.getByName(name), (_, state) => state.id);

const wakeEveryBuiltObject = async () => {
  await wakeTheDirectory();
  const { personalAgents, mcpHubs } = builtObjectNames();
  await Promise.all([
    ...personalAgents.map(wakePersonalAgent),
    ...mcpHubs.map(wakeMcpHub),
  ]);
};

await wakeEveryBuiltObject();
await reset();
forgetBuiltObjects();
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

beforeEach(async () => {
  await silenceOwnersSoFar();
  return silenceOwnersSoFar;
});

afterEach(() => {
  const tools = takeUndecodedToolCalls();
  if (tools.length > 0) {
    throw new Error(
      `A scripted tool call did not decode: ${tools.join(", ")}. Fix its input, or set refusedInput: true when the test scripts that failure on purpose.`
    );
  }
});
