import { mcpCatalogToolOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { ownerConfirmationNoteOf } from "./mcp-owner-confirmation.ts";
import type { McpToolCopy } from "./mcp-tool-copy.ts";

const noteOf = (entry: McpCatalogEntry, toolName: string) => {
  const listed = mcpCatalogToolOf(entry, toolName);
  const sentences = [
    ...(listed?.confirmationArgument === undefined
      ? []
      : [ownerConfirmationNoteOf(listed.confirmationArgument)]),
    ...(listed?.modelNote === undefined ? [] : [listed.modelNote]),
  ];
  return sentences.length === 0
    ? []
    : [{ tool: toolName, note: sentences.join(" ") }];
};

export const mcpToolNotesOf = (
  entry: McpCatalogEntry,
  tools: readonly Pick<McpToolCopy, "name">[]
) => tools.flatMap(({ name }) => noteOf(entry, name));
