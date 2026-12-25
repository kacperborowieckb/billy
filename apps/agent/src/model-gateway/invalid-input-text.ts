import { loadToolsToolName } from "../deferred-tools/load-tools-names.ts";
import type { AgentTool } from "./agent-tool.ts";
import type { NamedInput } from "./tool-host.ts";

export const loadBeforeNextCallText = (toolName: string) =>
  `When you do not see the definition of ${toolName} now, you wrote this call without it: load it with ${loadToolsToolName} before the next call.`;

export const invalidInputTextOf = (
  tool: AgentTool,
  { toolName, input }: NamedInput,
  error: unknown
) =>
  [
    String(error),
    ...(tool.deferred === true ? [loadBeforeNextCallText(toolName)] : []),
    ...(tool.helpWithInvalidInput === undefined
      ? []
      : [tool.helpWithInvalidInput(input)]),
  ].join("\n");
