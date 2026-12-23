import type { AgentTool } from "../model-gateway/agent-tool.ts";

export const onlyReadsOf = (tool: AgentTool): AgentTool => ({
  ...tool,
  callClassOf: (input) =>
    tool.callClassOf(input) === "Read" ? "Read" : "Blocked",
});
