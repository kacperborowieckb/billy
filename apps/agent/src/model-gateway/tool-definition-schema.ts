import { Schema } from "effect";

export const ToolDefinitionSchema = Schema.Struct({
  type: Schema.Literal("function"),
  name: Schema.String,
  description: Schema.String,
  inputSchema: Schema.Record(Schema.String, Schema.Unknown),
  deferred: Schema.optionalKey(Schema.Literal(true)),
});

export type ToolDefinition = typeof ToolDefinitionSchema.Type;

export const ToolDefinitionsJsonSchema = Schema.fromJsonString(
  Schema.Array(ToolDefinitionSchema)
);
