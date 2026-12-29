import { Option, Schema } from "effect";

import { deferredMarkOf } from "../model-gateway/deferred-mark.ts";
import type { ToolDefinition } from "../model-gateway/tool-definition-schema.ts";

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
  definitions.map((definition) => ({
    name: definition.name,
    inputFieldNames: inputFieldNamesOf(definition.inputSchema),
    ...deferredMarkOf(definition),
  }));
