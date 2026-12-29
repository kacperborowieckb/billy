import { Effect } from "effect";

import type { AgentTools } from "./agent-tool.ts";
import { deferredMarkOf } from "./deferred-mark.ts";
import type { ToolDefinition } from "./tool-definition-schema.ts";

export const toolDefinitionsOf = (tools: AgentTools) =>
  Effect.promise(() =>
    Promise.all(
      Object.entries(tools).map(
        async ([name, agentTool]): Promise<ToolDefinition> => ({
          type: "function",
          name,
          description: agentTool.description,
          inputSchema: { ...(await agentTool.inputJsonSchema()) },
          ...deferredMarkOf(agentTool),
        })
      )
    )
  );
