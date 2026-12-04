import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { hubKeyPrefixes } from "../src/mcp/hub-key-prefixes.ts";

const mcpSourceDirectory = path.join(import.meta.dirname, "../src/mcp");

const storageCallWithLiteralKey =
  /\bstorage\s*\.\s*(?:get|put|delete|list)\s*(?:<[^>]*>)?\(\s*(?:\{\s*prefix:\s*)?[`"'](?<key>[a-z][^`"'$]*)/gu;

const literalKeysUsedWithStorage = () =>
  readdirSync(mcpSourceDirectory)
    .filter((file) => file.endsWith(".ts"))
    .flatMap((file) =>
      [
        ...readFileSync(path.join(mcpSourceDirectory, file), "utf-8").matchAll(
          storageCallWithLiteralKey
        ),
      ].map((match) => `${file}: ${match.groups?.["key"]}`)
    );

describe("The key prefixes of the MCP Hub", () => {
  it("come from hubKeyPrefixes, and no storage call in src/mcp writes a literal key", () => {
    expect(literalKeysUsedWithStorage()).toEqual([]);
  });

  it("are all distinct and end with a colon", () => {
    const prefixes = Object.values(hubKeyPrefixes);

    expect(new Set(prefixes).size).toBe(prefixes.length);
    expect(prefixes.every((prefix) => prefix.endsWith(":"))).toBe(true);
  });
});
