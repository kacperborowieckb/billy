import type { McpToolCopy } from "./mcp-tool-copy.ts";

export const mcpAnnotationRiskClasses = [
  "read",
  "change",
  "needsApproval",
] as const;

export type McpAnnotationRiskClass = (typeof mcpAnnotationRiskClasses)[number];

export const mcpAnnotationRiskClassOf = ({
  readOnlyHint,
  destructiveHint,
}: McpToolCopy["annotations"]): McpAnnotationRiskClass => {
  if (readOnlyHint === true) {
    return "read";
  }
  return destructiveHint === false ? "change" : "needsApproval";
};
