import { Option, Schema } from "effect";

import type { ToolDefinition } from "../model-gateway/tool-definitions.ts";

export const OfferedToolsSchema = Schema.Array(
  Schema.Struct({
    name: Schema.String,
    inputFieldNames: Schema.Array(Schema.String),
    deferred: Schema.optionalKey(Schema.Literal(true)),
  })
);

export type OfferedTools = typeof OfferedToolsSchema.Type;

const PropertiesSchema = Schema.Struct({
  properties: Schema.Record(Schema.String, Schema.Unknown),
});

const decodeProperties = Schema.decodeUnknownOption(PropertiesSchema);

const inputFieldNamesOf = (inputSchema: unknown) =>
  Option.match(decodeProperties(inputSchema), {
    onNone: () => [],
    onSome: ({ properties }) => Object.keys(properties),
  });

export const offeredToolsOfDefinitions = (
  definitions: readonly ToolDefinition[]
): OfferedTools =>
  definitions.map(({ name, inputSchema, deferred }) => ({
    name,
    inputFieldNames: inputFieldNamesOf(inputSchema),
    ...(deferred === true ? { deferred } : {}),
  }));
