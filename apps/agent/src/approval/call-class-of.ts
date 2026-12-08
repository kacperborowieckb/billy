import type { CallClass } from "./call-class.ts";
import type { GatedTool } from "./tool-gate.ts";

export const callClassOf = (tool: GatedTool, input: unknown): CallClass => {
  const riskClass = tool.riskClassOf(input);
  if (riskClass === "blocked") {
    return "Blocked";
  }
  if (tool.writesForgetPlan === true || tool.alwaysAsks === true) {
    return "AlwaysAsk";
  }
  if (riskClass === "read") {
    return "Read";
  }
  if (tool.outsideDestinationsOf(input).length > 0) {
    return tool.outsideWriteClassOf?.(input) ?? "Lasting";
  }
  if (riskClass === "needsApproval") {
    return "AlwaysAsk";
  }
  return tool.cannotBeUndone === true ? "Lasting" : "Undoable";
};
