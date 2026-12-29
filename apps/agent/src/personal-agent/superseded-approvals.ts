import type { ModelMessage, ToolCallPart } from "ai";
import { Effect, Option } from "effect";

import { openApprovals } from "../approval/open-approvals.ts";
import { holdsStoredActions } from "../approval/pending-approval.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import {
  makeProposalToolName,
  withdrawProposalToolName,
} from "../approval/proposal-tool-names.ts";
import { isWithdrawable } from "../approval/proposal-withdrawal.ts";
import {
  actionsOfOffer,
  pendingApprovalIdOfCallId,
} from "../approval/proposal.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTool, AgentTools } from "../model-gateway/agent-tool.ts";
import { toolOfCall } from "../model-gateway/tool-of-call.ts";
import { assistantPartsOf, isToolCall, toolOutputsOf } from "./tool-steps.ts";

const actionsOf = (approval: PendingApproval) => {
  if (holdsStoredActions(approval)) {
    return actionsOfOffer(approval.proposal);
  }
  return approval.kind === "approval"
    ? [{ toolName: approval.toolName, frozenInput: approval.frozenInput }]
    : [];
};

const toolOfAction = (
  tools: AgentTools,
  call: { readonly toolName: string; readonly input: unknown }
) =>
  toolOfCall(tools, call) ??
  toolOfCall(
    toolNamed(tools, makeProposalToolName)?.offeredActionTools ?? {},
    call
  );

const recordsOfApproval = (tools: AgentTools, approval: PendingApproval) =>
  actionsOf(approval).flatMap(({ toolName, frozenInput }) => {
    const tool: AgentTool | undefined = toolOfAction(tools, {
      toolName,
      input: frozenInput,
    });
    return tool === undefined ? [] : tool.recordsOf(frozenInput);
  });

const directChangesOf = (tools: AgentTools, steps: readonly ModelMessage[]) => {
  const outputs = toolOutputsOf(steps);
  return steps
    .flatMap((message) => assistantPartsOf(message).filter(isToolCall))
    .filter((call) => {
      const tool = toolOfCall(tools, call);
      const output = outputs.get(call.toolCallId);
      return (
        tool !== undefined &&
        output?.type === "json" &&
        tool.changeResultOf(output.value) === "ran" &&
        tool.changeOf(call.input) !== undefined
      );
    });
};

const changedRecordsOf = Effect.fnUntraced(function* changedRecordsOf(
  tools: AgentTools,
  steps: readonly ModelMessage[]
) {
  const pendingApprovals = yield* PendingApprovals;
  const records = new Set<string>();
  const notApprovedRun = yield* Effect.filter(
    directChangesOf(tools, steps),
    (call: ToolCallPart) =>
      pendingApprovals
        .byId(pendingApprovalIdOfCallId(call.toolCallId))
        .pipe(Effect.map(Option.isNone))
  );
  for (const call of notApprovedRun) {
    for (const record of toolOfCall(tools, call)?.recordsOf(call.input) ?? []) {
      records.add(record);
    }
  }
  return records;
});

export const withdrawApprovalsSupersededBy = Effect.fnUntraced(
  function* withdrawApprovalsSupersededBy(
    eventId: string,
    tools: AgentTools,
    steps: readonly ModelMessage[]
  ) {
    if (toolNamed(tools, withdrawProposalToolName) === undefined) {
      return;
    }
    const changed = yield* changedRecordsOf(tools, steps);
    if (changed.size === 0) {
      return;
    }
    const pendingApprovals = yield* PendingApprovals;
    for (const approval of (yield* openApprovals).filter(isWithdrawable)) {
      if (
        recordsOfApproval(tools, approval).some((record) => changed.has(record))
      ) {
        yield* pendingApprovals.withdraw({
          eventId,
          pendingApprovalId: approval.pendingApprovalId,
        });
      }
    }
  }
);
