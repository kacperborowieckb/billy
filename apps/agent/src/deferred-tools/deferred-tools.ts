import type { AgentTool, AgentTools } from "../model-gateway/agent-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { loadToolsToolName } from "./load-tools-names.ts";
import { loadToolsTool } from "./load-tools-tool.ts";

const deferredUnlessCore = (tool: AgentTool): AgentTool =>
  tool.ability?.core === true ? tool : { ...tool, deferred: true };

export const withDeferredTools = (
  services: RecordedToolServices,
  tools: AgentTools
): AgentTools => {
  const offered: AgentTools = Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [
      name,
      deferredUnlessCore(tool),
    ])
  );
  return Object.values(offered).some(({ deferred }) => deferred === true)
    ? { ...offered, [loadToolsToolName]: loadToolsTool(services, offered) }
    : offered;
};
