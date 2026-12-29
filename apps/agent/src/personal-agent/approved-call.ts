import type { JSONValue } from "ai";
import { Cause, Effect, Option } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import { approvalPathLog } from "../approval/approval-log.ts";
import {
  holdsStoredActions,
  showsCodeCard,
} from "../approval/pending-approval.ts";
import type {
  ApprovedToolCall,
  PendingApproval,
} from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { actionsOfOffer } from "../approval/proposal.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { failureReasonOf } from "../mcp/mcp-failure.ts";
import { unexpectedToolFailureMessage } from "../model-gateway/agent-tool.ts";
import type {
  AgentTools,
  AnsweredServerQuestion,
  ToolFailed,
} from "../model-gateway/agent-tool.ts";
import { runTappedCall } from "../model-gateway/call-runner.ts";
import { genericFailureReasonForOwner } from "../model-gateway/tool-failed.ts";
import { toolOfCall } from "../model-gateway/tool-of-call.ts";
import { listedCallsOfApproved } from "../receipt/listed-calls.ts";
import { factsOfApprovedCall } from "../run-tools/facts-of-run.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import type { ToolRun } from "../run-tools/tool-declaration.ts";
import { toolsOfRun } from "../run-tools/tools-of-run.ts";
import { Redactor } from "../tracing/redactor.ts";
import { AgentStorage } from "./agent-storage.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import type { Burst } from "./burst.ts";
import { originBurstOf } from "./origin-burst.ts";

export interface ApprovalAnswerSettings {
  readonly behavior: BehaviorConfig;
  readonly tools: AgentTools;
  readonly acknowledgedPresses?: Set<string>;
}

export const turnGoneReason = "The Turn of this Approval is no longer stored";

export const toolGoneReason =
  "it is from before an update of Billy and does not work any more, so nothing was changed";

const failedRun = (reason: string): ApprovalRunOutcome => ({
  result: "failed",
  reason,
});

export const failedOutcomeOf = (
  { message, reasonForOwner, unconfirmed }: ToolFailed,
  redact: (text: string) => string
): ApprovalRunOutcome => {
  if (unconfirmed === true) {
    return { result: "unconfirmed" };
  }
  return {
    result: "failed",
    reason: redact(reasonForOwner ?? genericFailureReasonForOwner),
    detailForModel: redact(message),
  };
};

const toolsAfterTap = Effect.fnUntraced(function* toolsAfterTap(
  { behavior, tools }: ApprovalAnswerSettings,
  { origin, turnEventId }: PendingApproval,
  { facts, eventId }: Pick<ToolRun, "facts" | "eventId">
) {
  const burst =
    origin._tag === "OwnerMessageBurst"
      ? yield* originBurstOf(turnEventId)
      : Option.none<Burst>();
  if (origin._tag === "OwnerMessageBurst" && Option.isNone(burst)) {
    return Option.none<AgentTools>();
  }
  return Option.some<AgentTools>({
    ...tools,
    ...toolsOfRun({
      facts,
      eventId,
      services: { ...(yield* agentToolServices), behavior },
      burst,
      answeredBurst: Option.none(),
      ...(origin._tag === "BackgroundJobRun"
        ? { jobId: origin.jobId, jobStep: origin }
        : {}),
      cards: {
        database: (yield* AgentStorage).database,
        draftCard: (yield* PendingApprovals).draft,
        draftProposal: (yield* PendingApprovals).draftProposal,
      },
    }),
  });
});

export const toolsOfApproval = (
  settings: ApprovalAnswerSettings,
  approval: PendingApproval,
  recordingEventId: string
) =>
  toolsAfterTap(settings, approval, {
    facts: runFacts.afterTap,
    eventId: recordingEventId,
  });

export const turnToolsOf = (
  settings: ApprovalAnswerSettings,
  approval: PendingApproval
) =>
  toolsAfterTap(settings, approval, {
    facts: factsOfApprovedCall(approval.origin),
    eventId: approval.turnEventId,
  });

export const hasExternalEffect = Effect.fnUntraced(function* hasExternalEffect(
  settings: ApprovalAnswerSettings,
  approval: PendingApproval
) {
  const turnTools = yield* turnToolsOf(settings, approval);
  if (Option.isNone(turnTools)) {
    return false;
  }
  if (!holdsStoredActions(approval)) {
    const tool = toolOfCall(turnTools.value, {
      toolName: approval.toolName,
      input: approval.frozenInput,
    });
    return tool === undefined
      ? false
      : yield* tool.hasExternalEffectOf(approval.frozenInput);
  }
  return actionsOfOffer(approval.proposal).some(
    ({ toolName, frozenInput }) =>
      toolOfCall(turnTools.value, { toolName, input: frozenInput })
        ?.hasExternalEffect === true
  );
});

export interface ApprovedRun {
  readonly answerEventId: string;
  readonly serverAnswer: AnsweredServerQuestion | undefined;
}

export interface ApprovedCallRun extends ApprovedRun {
  readonly call: ApprovedToolCall;
}

const listForUndo = Effect.fnUntraced(function* listForUndo(
  tools: AgentTools,
  {
    turnEventId,
    call: { callId, toolName, frozenInput },
  }: { readonly turnEventId: string; readonly call: ApprovedToolCall },
  output: JSONValue
) {
  const { undos } = yield* agentToolServices;
  const call = {
    type: "tool-call" as const,
    toolCallId: callId,
    toolName,
    input: frozenInput,
  };
  yield* Effect.forEach(
    listedCallsOfApproved(tools, call, output),
    (listed) => undos.list(turnEventId, listed),
    { discard: true }
  ).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The tapped call was not listed for an undo", cause)
    )
  );
});

export const runApprovedCall = Effect.fnUntraced(function* runApprovedCall(
  settings: ApprovalAnswerSettings,
  approval: PendingApproval,
  { call, answerEventId, serverAnswer }: ApprovedCallRun
) {
  const {
    callId,
    toolName,
    frozenInput,
    expectedFingerprint,
    contentFingerprint,
    ownerSummary,
  } = call;
  const redactor = yield* Redactor;
  const turnTools = yield* turnToolsOf(settings, approval);
  const couldNotStart = (reason: string) =>
    approvalPathLog({
      pendingApprovalId: approval.pendingApprovalId,
      step: "run_could_not_start",
      toolName,
      reason,
    });
  if (Option.isNone(turnTools)) {
    yield* couldNotStart("turn_gone");
    return failedRun(turnGoneReason);
  }
  const tool = toolOfCall(turnTools.value, { toolName, input: frozenInput });
  if (tool === undefined) {
    yield* couldNotStart("tool_gone");
    return failedRun(toolGoneReason);
  }
  return yield* runTappedCall({
    tool,
    frozenInput,
    approved: {
      pendingApprovalId: approval.pendingApprovalId,
      toolCallId: callId,
      expectedFingerprint,
      ownerSummary,
      contentFingerprint,
      shownInCodeCard: showsCodeCard(approval),
      questionTurn: {
        turnEventId: answerEventId,
        trustLevel: approval.trustLevel,
      },
      recordIds: approval.recordIds,
      serverAnswer,
    },
  }).pipe(
    Effect.tap((output) =>
      listForUndo(
        turnTools.value,
        { turnEventId: approval.turnEventId, call },
        output as JSONValue
      )
    ),
    Effect.map(
      (output): ApprovalRunOutcome =>
        tool.approvedRunOutcomeOf?.(output) ?? {
          result: "executed",
          output,
        }
    ),
    Effect.catchTag("ToolFailed", (failure) =>
      Effect.succeed(failedOutcomeOf(failure, redactor.redact))
    ),
    Effect.catchCause((cause) =>
      approvalPathLog({
        pendingApprovalId: approval.pendingApprovalId,
        step: "run_failed_unexpectedly",
        toolName,
        result: "failed",
        reason: failureReasonOf(Cause.squash(cause)),
      }).pipe(Effect.as(failedRun(unexpectedToolFailureMessage)))
    )
  );
});
