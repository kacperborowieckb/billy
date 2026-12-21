import type { JSONValue } from "ai";
import { Cause, Effect, Option } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import { approvalPathLog } from "../approval/approval-log.ts";
import {
  holdsStoredActions,
  showsCodeCard,
  toolNamesOf,
} from "../approval/pending-approval.ts";
import type {
  ApprovedToolCall,
  PendingApproval,
} from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { forgetExecuteTool } from "../forget/forget-execute-tool.ts";
import { forgetExecuteToolName } from "../forget/forget-plans.ts";
import { failureReasonOf } from "../mcp/mcp-failure.ts";
import {
  toolNamed,
  unexpectedToolFailureMessage,
} from "../model-gateway/agent-tool.ts";
import type {
  AgentTools,
  AnsweredServerQuestion,
  ToolFailed,
} from "../model-gateway/agent-tool.ts";
import { runTappedCall } from "../model-gateway/call-runner.ts";
import { genericFailureReasonForOwner } from "../model-gateway/tool-failed.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { undoableCallsOfApproved } from "../receipt/receipt.ts";
import { answerCheckInTool } from "../routine/answer-check-in-tool.ts";
import {
  answerCheckInToolName,
  snoozeCheckInToolName,
} from "../routine/routine-tool-names.ts";
import { snoozeCheckInTool } from "../routine/snooze-check-in-tool.ts";
import { storedScriptCardTools } from "../stored-script/stored-script-card-tools.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { Redactor } from "../tracing/redactor.ts";
import { watchCardTools } from "../trigger/watch-card-tools.ts";
import { AgentStorage } from "./agent-storage.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import type { Burst } from "./burst.ts";
import { originBurstOf } from "./origin-burst.ts";
import { mainConversationTools } from "./owner-message-tools.ts";
import { storedScriptToolServicesOf } from "./stored-scripts-tool-of.ts";
import { triggerToolServicesOf } from "./triggers-tool-of.ts";

export interface ApprovalAnswerSettings {
  readonly behavior: BehaviorConfig;
  readonly tools: AgentTools;
  readonly acknowledgedPresses?: Set<string>;
}

export const turnGoneReason = "The Turn of this Approval is no longer stored";

export const toolGoneReason = "The tool of this Approval no longer exists";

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

const mainConversationToolsWith = Effect.fnUntraced(
  function* mainConversationToolsWith(
    { behavior, tools }: ApprovalAnswerSettings,
    burst: Option.Option<Burst>,
    eventId: string
  ) {
    return {
      ...tools,
      ...mainConversationTools(
        { burst, eventId, answeredBurst: Option.none() },
        { ...(yield* agentToolServices), behavior }
      ),
    } satisfies AgentTools;
  }
);

export const toolsOfApproval = Effect.fnUntraced(function* toolsOfApproval(
  settings: ApprovalAnswerSettings,
  { origin, turnEventId }: PendingApproval,
  recordingEventId: string
) {
  if (origin._tag !== "OwnerMessageBurst") {
    return Option.some<AgentTools>(
      yield* mainConversationToolsWith(
        settings,
        Option.none(),
        recordingEventId
      )
    );
  }
  const burst = yield* originBurstOf(turnEventId);
  if (Option.isNone(burst)) {
    return Option.none<AgentTools>();
  }
  return Option.some<AgentTools>(
    yield* mainConversationToolsWith(settings, burst, recordingEventId)
  );
});

export const turnToolsOf = Effect.fnUntraced(function* turnToolsOf(
  settings: ApprovalAnswerSettings,
  approval: PendingApproval
) {
  const tools = yield* toolsOfApproval(
    settings,
    approval,
    approval.turnEventId
  );
  if (Option.isNone(tools)) {
    return tools;
  }
  const services = yield* agentToolServices;
  return Option.some<AgentTools>({
    ...tools.value,
    ...watchCardTools(
      {
        ...triggerToolServicesOf({
          ...services,
          behavior: settings.behavior,
        }),
        database: (yield* AgentStorage).database,
        draftCard: (yield* PendingApprovals).draft,
      },
      approval.turnEventId
    ),
    ...storedScriptCardTools(
      {
        ...storedScriptToolServicesOf({
          ...services,
          behavior: settings.behavior,
        }),
        database: (yield* AgentStorage).database,
        draftCard: (yield* PendingApprovals).draft,
      },
      approval.turnEventId
    ),
    [forgetExecuteToolName]: forgetExecuteTool({
      forgetExecutor: services.forgetExecutor,
      eventId: approval.turnEventId,
      progress: services.progress,
      redactor: services.redactor,
    }),
    [answerCheckInToolName]: answerCheckInTool({
      routines: services.routines,
      eventId: approval.turnEventId,
      progress: services.progress,
      redactor: services.redactor,
    }),
    [snoozeCheckInToolName]: snoozeCheckInTool({
      routines: services.routines,
      schedules: services.schedules,
      ownerTimeZone: ownerTimeZone(settings.behavior).pipe(
        Effect.provideService(OwnerPreferences, services.preferences),
        Effect.orDie
      ),
      eventId: approval.turnEventId,
      progress: services.progress,
      redactor: services.redactor,
    }),
  });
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
    const tool = toolNamed(turnTools.value, approval.toolName);
    return tool === undefined
      ? false
      : yield* tool.hasExternalEffectOf(approval.frozenInput);
  }
  return toolNamesOf(approval).some(
    (toolName) =>
      toolNamed(turnTools.value, toolName)?.hasExternalEffect === true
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
    undoableCallsOfApproved(tools, call, output),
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
  const tool = toolNamed(turnTools.value, toolName);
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
