import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const mcpSourceDirectory = path.join(import.meta.dirname, "../src/mcp");

const registryFile = "hub-key-prefixes.ts";

const textsThatAreNoStorageKeys = new Set([
  "verifier:",
  "client-secret:",
  "origin-bound:",
  "mcp-tool-definition-changed:",
  "mcp-connection-state:",
  "mcp-connection-added:",
  "mcp-connection-removed:",
]);

const sourcesOfMcp = readdirSync(mcpSourceDirectory)
  .filter((file) => file.endsWith(".ts") && file !== registryFile)
  .map((file) => ({
    file,
    source: readFileSync(path.join(mcpSourceDirectory, file), "utf-8"),
  }));

const keyLikeLiteral = /[`"'](?<text>[a-z][a-z0-9-]*:)(?:\$\{|[`"'])/gu;

const keyLikeLiteralsOutsideRegistry = () =>
  sourcesOfMcp.flatMap(({ file, source }) =>
    [...source.matchAll(keyLikeLiteral)]
      .map((match) => match.groups?.["text"] ?? "")
      .filter((text) => !textsThatAreNoStorageKeys.has(text))
      .filter((text) => !text.startsWith("http"))
      .map((text) => `${file}: ${text}`)
  );

describe("The key prefixes of the MCP Hub", () => {
  it("come from hubKeyPrefixes, and no code in src/mcp builds a key from a literal prefix", () => {
    expect(keyLikeLiteralsOutsideRegistry()).toEqual([]);
  });
});
