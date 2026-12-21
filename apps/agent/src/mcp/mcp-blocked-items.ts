import { Schema } from "effect";

import { mcpArgumentDeclarationOf } from "./mcp-pinned-definition.ts";
import type { McpPinnedDefinitionSchema } from "./mcp-pinned-definition.ts";

const NonEmptyTextSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1))
);

export const McpBlockedItemsSchema = Schema.Struct({
  arguments: Schema.NonEmptyArray(NonEmptyTextSchema),
  items: Schema.NonEmptyArray(NonEmptyTextSchema),
});

export type McpBlockedItems = typeof McpBlockedItemsSchema.Type;

export const holdsBlockedMcpItem = (
  blocked: McpBlockedItems | undefined,
  args: Readonly<Record<string, unknown>>
) =>
  blocked !== undefined &&
  blocked.arguments
    .flatMap((argument) => args[argument])
    .some((value) => blocked.items.some((item) => item === value));

export const mcpBlockedItemsProblemsOf = (
  catalogId: string,
  tool: {
    readonly name: string;
    readonly blockedItems?: McpBlockedItems | undefined;
    readonly pinnedDefinition?:
      | typeof McpPinnedDefinitionSchema.Type
      | undefined;
  }
) => {
  const { inputSchema = {} } = tool.pinnedDefinition ?? {};
  return (tool.blockedItems?.arguments ?? [])
    .filter(
      (argument) =>
        mcpArgumentDeclarationOf(inputSchema, argument) === undefined
    )
    .map(
      (argument) =>
        `${catalogId} declares blocked items for ${tool.name} that do not fit: the call has no argument ${argument}`
    );
};
