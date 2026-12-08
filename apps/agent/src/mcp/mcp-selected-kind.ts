import { Schema } from "effect";

import { mcpToolKinds } from "./mcp-annotation-kind.ts";

export const McpSelectedKindSchema = Schema.Struct({
  selector: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  kinds: Schema.Record(Schema.String, Schema.Literals(mcpToolKinds)),
});

export type McpSelectedKind = typeof McpSelectedKindSchema.Type;

export const selectedMcpKindOf = (
  selection: McpSelectedKind | undefined,
  args: Readonly<Record<string, unknown>>
) => {
  if (selection === undefined) {
    return;
  }
  const selected = args[selection.selector];
  return typeof selected === "string" &&
    Object.hasOwn(selection.kinds, selected)
    ? selection.kinds[selected]
    : undefined;
};
