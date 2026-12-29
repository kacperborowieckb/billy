import { toolNamed } from "./agent-tool.ts";
import type { AgentTool, AgentTools, JoinedOperations } from "./agent-tool.ts";
import { requestedOpOf } from "./requested-op.ts";

export const operationOfInput = (
  { operations }: Pick<JoinedOperations, "operations">,
  input: unknown
): AgentTool | undefined => {
  const op = requestedOpOf(input);
  return op === undefined ? undefined : toolNamed(operations, op);
};

export const toolOfInput = (tool: AgentTool, input: unknown): AgentTool =>
  (tool.joined === undefined
    ? undefined
    : operationOfInput(tool.joined, input)) ?? tool;

export const toolOfCall = (
  tools: AgentTools,
  { toolName, input }: { readonly toolName: string; readonly input: unknown }
): AgentTool | undefined => {
  const tool = toolNamed(tools, toolName);
  return tool === undefined ? undefined : toolOfInput(tool, input);
};
