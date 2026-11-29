import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Data, Effect } from "effect";

import { mcpCatalogProblems } from "../src/mcp/mcp-catalog.ts";
import type { McpCatalogEntry } from "../src/mcp/mcp-catalog.ts";
import { agentRoot } from "./workspace.ts";

export const mcpProfileDirectory = nodePath.join(agentRoot, "src/mcp/profiles");

export const mcpProfilePath = (directory: string, catalogId: string) =>
  nodePath.join(directory, `${catalogId}.json`);

export class McpProfileUnusable extends Data.TaggedError("McpProfileUnusable")<{
  readonly path: string;
  readonly detail: string;
}> {
  override get message() {
    return `The MCP profile ${this.path} cannot be used: ${this.detail}`;
  }
}

const validProfile = Effect.fnUntraced(function* validProfile(
  path: string,
  profile: unknown
) {
  const problems = mcpCatalogProblems([profile]);
  if (problems.length > 0) {
    return yield* new McpProfileUnusable({
      path,
      detail: problems.join("; "),
    });
  }
  return profile as McpCatalogEntry;
});

export const readMcpProfile = Effect.fnUntraced(function* readMcpProfile(
  path: string,
  catalogId: string
) {
  const parsed = yield* Effect.try({
    try: (): unknown => JSON.parse(readFileSync(path, "utf-8")),
    catch: (error) =>
      new McpProfileUnusable({
        path,
        detail: `${String(error)}. A new server needs a file with catalogId, displayName, description, serverUrl, and an empty tools list.`,
      }),
  });
  const profile = yield* validProfile(path, parsed);
  if (profile.catalogId !== catalogId) {
    return yield* new McpProfileUnusable({
      path,
      detail: `its catalogId is ${profile.catalogId}, not ${catalogId}`,
    });
  }
  return profile;
});

const replaceFile = (path: string, content: string) => {
  const staged = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(staged, content);
    renameSync(staged, path);
  } finally {
    rmSync(staged, { force: true });
  }
};

export const writeMcpProfile = Effect.fnUntraced(function* writeMcpProfile(
  path: string,
  profile: McpCatalogEntry
) {
  yield* validProfile(path, profile);
  yield* Effect.try({
    try: () => replaceFile(path, `${JSON.stringify(profile, null, 2)}\n`),
    catch: (error) => new McpProfileUnusable({ path, detail: String(error) }),
  });
});
