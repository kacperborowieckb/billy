import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { withEachOperation } from "../model-gateway/joined-tool.ts";

export const onlyReadsOf = (tool: AgentTool): AgentTool =>
  withEachOperation(tool, (operation) => ({
    ...operation,
    callClassOf: (input) =>
      operation.callClassOf(input) === "Read" ? "Read" : "Blocked",
  }));
