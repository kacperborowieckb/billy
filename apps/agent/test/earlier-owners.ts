import { env } from "cloudflare:test";

import {
  builtObjectNames,
  silencePersonalAgents,
} from "./built-durable-objects.ts";

export const directoryOwnerIds = async () => {
  const { results } = await env.DIRECTORY.prepare(
    "SELECT owner_id FROM owners"
  ).all<{ owner_id: string }>();
  return results.map((row) => row.owner_id);
};

export const silenceOwnersSoFar = async () =>
  silencePersonalAgents([
    ...(await directoryOwnerIds()),
    ...builtObjectNames().personalAgents,
  ]);
