import { higherRiskClass } from "../approval/risk-class.ts";
import type { RiskClass } from "../approval/risk-class.ts";
import { mcpCallAlwaysAsks } from "./mcp-always-ask.ts";
import { mcpCatalogToolOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry, McpCatalogTool } from "./mcp-catalog.ts";
import { selectedMcpRiskClassOf } from "./mcp-selected-risk-class.ts";
import type { McpToolCopy } from "./mcp-tool-copy.ts";
import type { FingerprintedMcpToolCopy } from "./mcp-tool-fingerprint.ts";

export type McpClassifiedTool = Pick<
  FingerprintedMcpToolCopy,
  "name" | "fingerprint" | "annotations"
>;

export interface McpClassifiedCall {
  readonly tool: McpClassifiedTool;
  readonly args: Readonly<Record<string, unknown>>;
}

const riskClassOfAnnotations = ({
  readOnlyHint,
  destructiveHint,
}: McpToolCopy["annotations"]): RiskClass => {
  if (readOnlyHint === true) {
    return "read";
  }
  return destructiveHint === false ? "change" : "needsApproval";
};

const changedSinceReview = (
  { fingerprint }: McpCatalogTool,
  tool: McpClassifiedTool
) => fingerprint !== undefined && fingerprint !== tool.fingerprint;

const profiledRiskClassOf = (
  listed: McpCatalogTool,
  { tool, args }: McpClassifiedCall
) => {
  const annotated = riskClassOfAnnotations(tool.annotations);
  const profiled =
    selectedMcpRiskClassOf(listed.riskClassBySelection, args) ??
    listed.riskClass ??
    annotated;
  return changedSinceReview(listed, tool)
    ? higherRiskClass(annotated, profiled)
    : profiled;
};

export const mcpRiskClassOf = (
  entry: McpCatalogEntry,
  call: McpClassifiedCall
): RiskClass => {
  const listed = mcpCatalogToolOf(entry, call.tool.name);
  if (listed === undefined) {
    return riskClassOfAnnotations(call.tool.annotations);
  }
  const profiled = profiledRiskClassOf(listed, call);
  return mcpCallAlwaysAsks(listed, call.args)
    ? higherRiskClass(profiled, "needsApproval")
    : profiled;
};
