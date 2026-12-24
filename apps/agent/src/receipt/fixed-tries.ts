import type { ToolCallPart } from "ai";

import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTool, AgentTools } from "../model-gateway/agent-tool.ts";
import { isUnconfirmedToolMessage } from "../personal-agent/recorded-tool.ts";
import type { ToolOutput } from "../personal-agent/tool-steps.ts";
import type { ChangeResult } from "./tool-change.ts";

const succeededResults: ReadonlySet<ChangeResult> = new Set([
  "ran",
  "changed_nothing",
  "listed_as_saved",
]);

const isFailedOrDeniedTry = (tool: AgentTool, output: ToolOutput | undefined) =>
  output !== undefined &&
  (output.type === "error-json" ||
    (output.type === "error-text" && !isUnconfirmedToolMessage(output.value)) ||
    (tool.fixesEveryTry &&
      (output.type === "execution-denied" ||
        (output.type === "json" &&
          tool.changeResultOf(output.value) === "not_run"))));

const failureMessageOf = (output: ToolOutput | undefined) =>
  output?.type === "error-text" ? output.value : "";

interface FailedTry {
  readonly call: ToolCallPart;
  readonly output: ToolOutput | undefined;
}

const areDisjoint = (some: readonly string[], others: readonly string[]) =>
  some.length > 0 &&
  others.length > 0 &&
  !some.some((value) => others.includes(value));

const areOtherRecords = (
  tool: AgentTool,
  failed: ToolCallPart,
  later: ToolCallPart
) => {
  const records = tool.recordsOf(failed.input);
  const laterRecords = tool.recordsOf(later.input);
  return records.length > 0 && laterRecords.length > 0
    ? areDisjoint(records, laterRecords)
    : areDisjoint(
        tool.recordNamesOf(failed.input),
        tool.recordNamesOf(later.input)
      );
};

const isSameChange = (
  tool: AgentTool,
  { call, output }: FailedTry,
  later: ToolCallPart
) =>
  tool.createsNew ||
  tool.isMissingTarget(failureMessageOf(output)) ||
  (tool.fixTargetOf(call.input) === tool.fixTargetOf(later.input) &&
    !areOtherRecords(tool, call, later));

const isFixableChange = (tool: AgentTool, input: unknown) =>
  tool.createsNew || tool.fixesEveryTry || tool.isUndoable(input);

const isSucceededChange = (tool: AgentTool, output: ToolOutput | undefined) =>
  output?.type === "json" &&
  succeededResults.has(tool.changeResultOf(output.value));

const succeededFixableCall = (
  tool: AgentTool,
  call: ToolCallPart,
  outputs: ReadonlyMap<string, ToolOutput>
) =>
  isFixableChange(tool, call.input) &&
  isSucceededChange(tool, outputs.get(call.toolCallId));

export const fixedTryCallIds = (
  tools: AgentTools,
  calls: readonly ToolCallPart[],
  outputs: ReadonlyMap<string, ToolOutput>
) =>
  new Set(
    calls.flatMap((failed, index) => {
      const tool = toolNamed(tools, failed.toolName);
      const failedOutput = outputs.get(failed.toolCallId);
      const isFixedLater =
        tool !== undefined &&
        isFailedOrDeniedTry(tool, failedOutput) &&
        isFixableChange(tool, failed.input) &&
        calls
          .slice(index + 1)
          .some(
            (later) =>
              later.toolName === failed.toolName &&
              isSameChange(
                tool,
                { call: failed, output: failedOutput },
                later
              ) &&
              succeededFixableCall(tool, later, outputs)
          );
      return isFixedLater ? [failed.toolCallId] : [];
    })
  );
