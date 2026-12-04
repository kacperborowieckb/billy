import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { hubKeyPrefixes } from "../src/mcp/hub-key-prefixes.ts";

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

  it("are all used by the code of the hub", () => {
    const unused = Object.keys(hubKeyPrefixes).filter(
      (name) =>
        !sourcesOfMcp.some(({ source }) =>
          new RegExp(`hubKeyPrefixes\\.${name}\\b`, "u").test(source)
        )
    );

    expect(unused).toEqual([]);
  });

  it("are all distinct and end with a colon", () => {
    const prefixes = Object.values(hubKeyPrefixes);

    expect(new Set(prefixes).size).toBe(prefixes.length);
    expect(prefixes.every((prefix) => prefix.endsWith(":"))).toBe(true);
  });
});
