import { Effect } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";

export const notReadCallReason =
  "A Background Job only reads through this tool, and this call is not a read, so code did not make it";

export const readCallsOnly = (tool: AgentTool): AgentTool => {
  const reads = (input: unknown) => tool.callClassOf(input) === "Read";
  const refused = Effect.fail(new ToolFailed({ message: notReadCallReason }));
  return {
    ...tool,
    callClassOf: (input) => (reads(input) ? "Read" : "Blocked"),
    ownerTapOf: (input) => (reads(input) ? tool.ownerTapOf(input) : undefined),
    runAllowed: (decision, call, observers) =>
      reads(call.input) ? tool.runAllowed(decision, call, observers) : refused,
    executeApproved: (frozenInput, approved) =>
      reads(frozenInput)
        ? tool.executeApproved(frozenInput, approved)
        : refused,
  };
};
