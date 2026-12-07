import { Effect, Option } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import { approvalPathLog } from "../approval/approval-log.ts";
import {
  approvedCallsOf,
  holdsStoredActions,
} from "../approval/pending-approval.ts";
import type {
  ApprovedToolCall,
  PendingApproval,
} from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { ProposalActionRuns } from "../approval/proposal-action-runs.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTool, AgentTools } from "../model-gateway/agent-tool.ts";
import { Redactor } from "../tracing/redactor.ts";
import { recordApprovedCallSteps } from "./approval-result-turn.ts";
import { failedOutcomeOf, turnToolsOf } from "./approved-call.ts";
import type { ApprovalAnswerSettings } from "./approved-call.ts";

export const changedTargetReason =
  "The data that this line names changed after the offer, so nothing ran";

export const changedTargetDetailForModel =
  "The record that this call names changed after the Owner saw its line. Code checks every line of an answer before the first call, so no call of this answer ran. Read the record again before you offer the change again.";

const changedTargetOutcome: ApprovalRunOutcome = {
  result: "failed",
  reason: changedTargetReason,
  detailForModel: changedTargetDetailForModel,
};

export interface ChangedTarget {
  readonly callIndex: number;
  readonly outcome: ApprovalRunOutcome;
}

const changedTargetOf = Effect.fnUntraced(function* changedTargetOf(
  tool: AgentTool,
  { frozenInput }: ApprovedToolCall,
  offeredFingerprint: string
) {
  const redactor = yield* Redactor;
  return yield* tool.targetFingerprintOf(frozenInput).pipe(
    Effect.map((current) =>
      Option.contains(current, offeredFingerprint)
        ? Option.none<ApprovalRunOutcome>()
        : Option.some(changedTargetOutcome)
    ),
    Effect.catchTag("ToolFailed", (failure) =>
      Effect.succeed(Option.some(failedOutcomeOf(failure, redactor.redact)))
    )
  );
});

const changedTargetsIn = Effect.fnUntraced(function* changedTargetsIn(
  tools: AgentTools,
  calls: readonly ApprovedToolCall[]
) {
  const changed: ChangedTarget[] = [];
  for (const [callIndex, call] of calls.entries()) {
    const tool = toolNamed(tools, call.toolName);
    if (tool === undefined || call.targetFingerprint === undefined) {
      continue;
    }
    const outcome = yield* changedTargetOf(tool, call, call.targetFingerprint);
    if (Option.isSome(outcome)) {
      changed.push({ callIndex, outcome: outcome.value });
    }
  }
  return changed;
});

const changedTargetsOf = Effect.fnUntraced(function* changedTargetsOf(
  settings: ApprovalAnswerSettings,
  approval: PendingApproval
) {
  const tools = yield* turnToolsOf(settings, approval);
  return Option.isNone(tools)
    ? []
    : yield* changedTargetsIn(tools.value, approvedCallsOf(approval));
});

const recordChangedTargets = Effect.fnUntraced(function* recordChangedTargets(
  eventId: string,
  approval: PendingApproval,
  [first, ...rest]: readonly [ChangedTarget, ...ChangedTarget[]]
) {
  const pendingApprovals = yield* PendingApprovals;
  const actionRuns = yield* ProposalActionRuns;
  const { pendingApprovalId } = approval;
  const calls = approvedCallsOf(approval);
  yield* approvalPathLog({
    pendingApprovalId,
    step: "target_changed_before_run",
  });
  for (const { callIndex, outcome } of [first, ...rest]) {
    if (holdsStoredActions(approval)) {
      yield* actionRuns.settleUnstarted({
        eventId,
        pendingApprovalId,
        actionIndex: callIndex,
        outcome,
      });
    }
    const call = calls[callIndex];
    if (call !== undefined) {
      yield* recordApprovedCallSteps(eventId, call, outcome);
    }
  }
  const run = { eventId, pendingApprovalId, outcome: first.outcome };
  yield* holdsStoredActions(approval)
    ? pendingApprovals.settleApproved(run)
    : pendingApprovals.recordRun(run);
});

export const stoppedByChangedTargets = Effect.fnUntraced(
  function* stoppedByChangedTargets(
    settings: ApprovalAnswerSettings,
    eventId: string,
    approval: PendingApproval
  ) {
    const [first, ...rest] = yield* changedTargetsOf(settings, approval);
    if (first === undefined) {
      return false;
    }
    yield* recordChangedTargets(eventId, approval, [first, ...rest]);
    return true;
  }
);
