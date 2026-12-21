import { mcpCallAlwaysAsks } from "./mcp-always-ask.ts";
import {
  higherMcpToolKind,
  mcpAnnotationKindOf,
} from "./mcp-annotation-kind.ts";
import type { McpToolKind } from "./mcp-annotation-kind.ts";
import { holdsBlockedMcpItem } from "./mcp-blocked-items.ts";
import { mcpCatalogToolOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry, McpCatalogTool } from "./mcp-catalog.ts";
import { selectedMcpKindOf } from "./mcp-selected-kind.ts";
import type { FingerprintedMcpToolCopy } from "./mcp-tool-fingerprint.ts";

export type McpClassifiedTool = Pick<
  FingerprintedMcpToolCopy,
  "name" | "fingerprint" | "annotations"
>;

export interface McpClassifiedCall {
  readonly tool: McpClassifiedTool;
  readonly args: Readonly<Record<string, unknown>>;
}

const changedSinceReview = (
  { fingerprint }: McpCatalogTool,
  tool: McpClassifiedTool
) => fingerprint !== undefined && fingerprint !== tool.fingerprint;

const profiledKindOf = (
  listed: McpCatalogTool,
  { tool, args }: McpClassifiedCall
) => {
  const annotated = mcpAnnotationKindOf(tool.annotations);
  const profiled =
    selectedMcpKindOf(listed.kindBySelection, args) ?? listed.kind ?? annotated;
  return changedSinceReview(listed, tool)
    ? higherMcpToolKind(annotated, profiled)
    : profiled;
};

export const mcpToolKindOf = (
  entry: McpCatalogEntry,
  call: McpClassifiedCall
): McpToolKind => {
  const listed = mcpCatalogToolOf(entry, call.tool.name);
  if (listed === undefined) {
    return mcpAnnotationKindOf(call.tool.annotations);
  }
  if (holdsBlockedMcpItem(listed.blockedItems, call.args)) {
    return "blocked";
  }
  const profiled = profiledKindOf(listed, call);
  return mcpCallAlwaysAsks(listed, call.args)
    ? higherMcpToolKind(profiled, "destructive")
    : profiled;
};
