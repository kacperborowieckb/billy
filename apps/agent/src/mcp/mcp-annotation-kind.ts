import type { McpToolCopy } from "./mcp-tool-copy.ts";

export const mcpAnnotationKinds = ["read", "write", "destructive"] as const;

export type McpAnnotationKind = (typeof mcpAnnotationKinds)[number];

export const mcpToolKinds = [...mcpAnnotationKinds, "blocked"] as const;

export type McpToolKind = (typeof mcpToolKinds)[number];

export const higherMcpToolKind = (
  first: McpToolKind,
  second: McpToolKind
): McpToolKind =>
  mcpToolKinds.indexOf(second) > mcpToolKinds.indexOf(first) ? second : first;

export const mcpAnnotationKindOf = ({
  readOnlyHint,
  destructiveHint,
}: McpToolCopy["annotations"]): McpAnnotationKind => {
  if (readOnlyHint === true) {
    return "read";
  }
  return destructiveHint === false ? "write" : "destructive";
};
