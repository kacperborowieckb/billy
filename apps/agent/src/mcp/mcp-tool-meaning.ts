import type { McpToolCopy } from "./mcp-tool-copy.ts";
import { mcpFingerprintsOf } from "./mcp-tool-fingerprint.ts";

const wordingKeywords: ReadonlySet<string> = new Set([
  "description",
  "title",
  "examples",
  "$comment",
]);

const keywordsOfNames: ReadonlySet<string> = new Set([
  "properties",
  "patternProperties",
  "$defs",
  "definitions",
  "dependentSchemas",
]);

const keywordsOfValues: ReadonlySet<string> = new Set([
  "enum",
  "const",
  "default",
]);

const withoutWording = (node: unknown, namesProperties = false): unknown => {
  if (Array.isArray(node)) {
    return node.map((item) => withoutWording(item));
  }
  if (typeof node !== "object" || node === null) {
    return node;
  }
  return Object.fromEntries(
    Object.entries(node)
      .filter(([key]) => namesProperties || !wordingKeywords.has(key))
      .map(([key, value]) => [
        key,
        !namesProperties && keywordsOfValues.has(key)
          ? value
          : withoutWording(value, !namesProperties && keywordsOfNames.has(key)),
      ])
  );
};

const meaningOf = async ({ name, inputSchema }: McpToolCopy) => {
  const fingerprints = await mcpFingerprintsOf([
    {
      name,
      description: "",
      inputSchema: withoutWording(inputSchema) as McpToolCopy["inputSchema"],
    },
  ]);
  return fingerprints[name];
};

const sameHints = (previous: McpToolCopy, live: McpToolCopy) =>
  previous.annotations.readOnlyHint === live.annotations.readOnlyHint &&
  previous.annotations.destructiveHint === live.annotations.destructiveHint;

export const keepsMcpToolMeaning = async (
  previous: McpToolCopy,
  live: McpToolCopy
) =>
  previous.name === live.name &&
  sameHints(previous, live) &&
  (await meaningOf(previous)) === (await meaningOf(live));
