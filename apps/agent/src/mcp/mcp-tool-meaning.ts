import type { McpToolCopy } from "./mcp-tool-copy.ts";
import { mcpFingerprintsOf } from "./mcp-tool-fingerprint.ts";

const wordingKeywords: ReadonlySet<string> = new Set([
  "description",
  "title",
  "examples",
  "$comment",
]);

const keywordsOfSchemaMaps: ReadonlySet<string> = new Set([
  "properties",
  "patternProperties",
  "$defs",
  "definitions",
  "dependentSchemas",
]);

const keywordsOfSchemas: ReadonlySet<string> = new Set([
  "items",
  "additionalProperties",
  "unevaluatedProperties",
  "unevaluatedItems",
  "additionalItems",
  "contains",
  "propertyNames",
  "not",
  "if",
  "then",
  "else",
]);

const keywordsOfSchemaLists: ReadonlySet<string> = new Set([
  "allOf",
  "anyOf",
  "oneOf",
  "prefixItems",
]);

const isRecord = (node: unknown): node is Record<string, unknown> =>
  typeof node === "object" && node !== null && !Array.isArray(node);

const schemaWithoutWording = (node: unknown): unknown => {
  if (Array.isArray(node)) {
    return node.map(schemaWithoutWording);
  }
  if (!isRecord(node)) {
    return node;
  }
  return Object.fromEntries(
    Object.entries(node)
      .filter(([keyword]) => !wordingKeywords.has(keyword))
      .map(([keyword, value]) => [
        keyword,
        subschemasWithoutWording(keyword, value),
      ])
  );
};

const subschemasWithoutWording = (keyword: string, value: unknown): unknown => {
  if (keywordsOfSchemas.has(keyword)) {
    return schemaWithoutWording(value);
  }
  if (keyword === "dependencies" && isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([name, dependency]) => [
        name,
        Array.isArray(dependency)
          ? dependency
          : schemaWithoutWording(dependency),
      ])
    );
  }
  if (keywordsOfSchemaLists.has(keyword) && Array.isArray(value)) {
    return value.map(schemaWithoutWording);
  }
  if (keywordsOfSchemaMaps.has(keyword) && isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([name, schema]) => [
        name,
        schemaWithoutWording(schema),
      ])
    );
  }
  return value;
};

const meaningOf = async ({ name, inputSchema }: McpToolCopy) => {
  const fingerprints = await mcpFingerprintsOf([
    {
      name,
      description: "",
      inputSchema: schemaWithoutWording(
        inputSchema
      ) as McpToolCopy["inputSchema"],
    },
  ]);
  return fingerprints[name];
};

export const sameMcpToolHints = (previous: McpToolCopy, live: McpToolCopy) =>
  previous.annotations.readOnlyHint === live.annotations.readOnlyHint &&
  previous.annotations.destructiveHint === live.annotations.destructiveHint;

export const keepsMcpToolMeaning = async (
  previous: McpToolCopy,
  live: McpToolCopy
) =>
  previous.name === live.name &&
  sameMcpToolHints(previous, live) &&
  (await meaningOf(previous)) === (await meaningOf(live));
