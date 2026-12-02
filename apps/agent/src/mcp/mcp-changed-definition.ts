import type { McpCallOutcome } from "./mcp-hub-contract.ts";
import type { McpToolCopy } from "./mcp-tool-copy.ts";

export const changedDefinitionOutcomeOf = (
  liveTools: readonly McpToolCopy[],
  tool: string
): McpCallOutcome => {
  const named = liveTools.filter(({ name }) => name === tool);
  const [liveTool] = named;
  return {
    _tag: "Failed",
    reason: "definition_changed",
    ...(named.length === 1 && liveTool !== undefined ? { liveTool } : {}),
  };
};
