import type { Tool, ToolApprovalStatus } from "ai";
import { Option } from "effect";
import type { Effect } from "effect";

import type { SettledGateDecision } from "../approval/tool-gate.ts";
import type { AgentTools, RunToolEffect } from "./agent-tool.ts";
import type { CallRunner } from "./call-runner.ts";
import type { ReviewedCall } from "./tool-approval.ts";

const approvalStatusOfDecision = (
  decision: SettledGateDecision
): ToolApprovalStatus => {
  if (decision._tag === "Deny") {
    return { type: "denied", reason: decision.reason };
  }
  if (decision._tag !== "AskOwner") {
    return "not-applicable";
  }
  return decision.reviewerReason === undefined
    ? "user-approval"
    : { type: "user-approval", reason: decision.reviewerReason };
};

export const approvalStatusOf =
  (
    runner: CallRunner,
    runPromise: <Output>(effect: Effect.Effect<Output>) => Promise<Output>
  ) =>
  async ({
    toolCall,
  }: {
    readonly toolCall: ReviewedCall;
  }): Promise<ToolApprovalStatus> =>
    Option.match(await runPromise(runner.decisionOf(toolCall)), {
      onNone: () => "not-applicable",
      onSome: approvalStatusOfDecision,
    });

export const aiSdkToolsOf = (
  tools: AgentTools,
  runner: CallRunner,
  runTool: RunToolEffect
): Record<string, Tool> =>
  Object.fromEntries(
    Object.entries(tools).map(([toolName, agentTool]) => [
      toolName,
      agentTool.toAiSdkTool(runTool, (call) =>
        runner.runDecided({ ...call, toolName })
      ),
    ])
  );
