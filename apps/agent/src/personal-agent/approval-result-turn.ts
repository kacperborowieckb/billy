import type { JSONValue, ModelMessage, ToolResultPart } from "ai";
import { Effect, Option } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import { approvalPathLog } from "../approval/approval-log.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { PendingApproval } from "../approval/pending-approvals.ts";
import { Channel } from "../channels/channel.ts";
import { answerTextOf } from "../mcp/mcp-server-question.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { Redactor } from "../tracing/redactor.ts";
import { whileAcknowledging } from "./acknowledge.ts";
import { toolsOfApproval } from "./approved-call.ts";
import type { ApprovalAnswerSettings } from "./approved-call.ts";
import { fail, failureNoticeText, failWithNotice } from "./delivery.ts";
import { Inbox } from "./inbox.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";
import type { ModelTurnResult } from "./model-turn-result.ts";
import { runModelTurn } from "./model-turn.ts";
import { openApprovalsSection } from "./open-approvals-section.ts";
import { reactSectionFor } from "./react-tool.ts";
import { unconfirmedToolMessage } from "./recorded-tool.ts";
import { staySilentSection } from "./stay-silent-tool.ts";
import type { FailureKind } from "./storage-values.ts";
import { storedToolNameOf } from "./tool-steps.ts";
import { TurnProgress } from "./turn-progress.ts";
import { traceOf } from "./turn-record.ts";
import { settleFromJournal } from "./turn-recovery.ts";
import { mainConversation } from "./turn-session.ts";

const ranOnApproval: ReadonlySet<PendingApproval["state"]> = new Set([
  "executed",
  "failed",
  "unconfirmed",
  "asked",
]);

export const failedApprovedCallMessage = (reason: string) =>
  `The approved call failed: ${reason}. Tell the Owner that it failed, and never say that it is done.`;

const failedRunText = ({
  reason,
  detailForModel,
}: Extract<ApprovalRunOutcome, { readonly result: "failed" }>) =>
  detailForModel === undefined
    ? failedApprovedCallMessage(reason)
    : `${failedApprovedCallMessage(reason)}\n${detailForModel}`;

const outputOfRun = (outcome: ApprovalRunOutcome): ToolResultPart["output"] => {
  switch (outcome.result) {
    case "executed":
    case "asked": {
      return { type: "json", value: outcome.output as JSONValue };
    }
    case "failed": {
      return { type: "error-text", value: failedRunText(outcome) };
    }
    case "unconfirmed": {
      return { type: "error-text", value: unconfirmedToolMessage };
    }
    default: {
      return outcome satisfies never;
    }
  }
};

export const approvedCallSteps = (
  {
    pendingApprovalId,
    toolName,
    frozenInput,
  }: Pick<PendingApproval, "pendingApprovalId" | "toolName" | "frozenInput">,
  outcome: ApprovalRunOutcome
): readonly ModelMessage[] => [
  {
    role: "assistant",
    content: [
      {
        type: "tool-call",
        toolCallId: pendingApprovalId,
        toolName,
        input: frozenInput,
      },
    ],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId: pendingApprovalId,
        toolName,
        output: outputOfRun(outcome),
      },
    ],
  },
];

export const recordApprovedCallSteps = Effect.fnUntraced(
  function* recordApprovedCallSteps(
    eventId: string,
    approval: PendingApproval,
    outcome: ApprovalRunOutcome
  ) {
    const progress = yield* TurnProgress;
    const redactor = yield* Redactor;
    yield* progress.recordSteps(
      eventId,
      approvedCallSteps(approval, outcome).map((message) =>
        redactor.redactMessage(message)
      )
    );
  }
);

const summaryForModel = ({
  summary,
  trustLevel,
}: Pick<PendingApproval, "summary" | "trustLevel">) =>
  trustLevel === "untrusted" ? markUntrustedContent(summary) : summary;

export const serverAnswerResultLine =
  "Code sent the call to the service again once, with this answer. The call and its outcome follow. Tell the Owner what happened, from that outcome only. If the service reports that the Owner denied it, do not try the action again with another write tool.";

const openingOf = (
  approval: Pick<
    PendingApproval,
    "pendingApprovalId" | "toolName" | "serverAnswer" | "serverQuestion"
  >
) => {
  const tool = storedToolNameOf(approval.toolName);
  const { serverAnswer, serverQuestion } = approval;
  return serverAnswer === null || serverQuestion === null
    ? `The Owner approved Approval ${approval.pendingApprovalId} (${tool}):`
    : `The Owner answered Server Question ${approval.pendingApprovalId} (${tool}) with ${answerTextOf(serverQuestion, serverAnswer)}:`;
};

export const approvalResultInput = (
  approval: Pick<
    PendingApproval,
    | "pendingApprovalId"
    | "toolName"
    | "summary"
    | "trustLevel"
    | "serverAnswer"
    | "serverQuestion"
  >
): ModelMessage => ({
  role: "user",
  content: [
    openingOf(approval),
    summaryForModel(approval),
    approval.serverAnswer === null
      ? "Code ran the approved call once. The call and its outcome follow. Tell the Owner what happened, from that outcome only."
      : serverAnswerResultLine,
  ].join("\n"),
});

export const approvalRunOf = Effect.fnUntraced(function* approvalRunOf(
  event: ApprovalAnsweredEvent,
  answeredByEvent: boolean
) {
  const pendingApprovals = yield* PendingApprovals;
  if (!answeredByEvent || event.answer === "reject") {
    return Option.none<PendingApproval>();
  }
  return (yield* pendingApprovals.byId(event.pendingApprovalId)).pipe(
    Option.filter((approval) => ranOnApproval.has(approval.state))
  );
});

const approvalResultRecovery = (approval: PendingApproval) => ({
  turnKind: "reply" as const,
  resumeUnsent: () => Effect.succeed("unanswered" as const),
  failureNoticeText: (kind: FailureKind | undefined) =>
    Effect.succeed(failureNoticeText(kind)),
  session: mainConversation,
  trustLevel: approval.trustLevel,
  inputs: [approvalResultInput(approval)],
  keepsDraftsOfToolCall: approval.pendingApprovalId,
});

const settleResultTurn = Effect.fnUntraced(function* settleResultTurn(
  event: ApprovalAnsweredEvent,
  result: ModelTurnResult
) {
  const inbox = yield* Inbox;
  switch (result._tag) {
    case "Sent":
    case "Silent":
    case "Superseded": {
      yield* inbox.markDone([event]);
      break;
    }
    case "Failed": {
      yield* failWithNotice({
        event,
        session: mainConversation,
        turnKind: "reply",
        failure: result.failure,
      });
      break;
    }
    case "SendFailed": {
      yield* fail(event, "reply", result.failure);
      break;
    }
    default: {
      return result satisfies never;
    }
  }
});

export interface ApprovalResult {
  readonly ownerId: OwnerId;
  readonly settings: ApprovalAnswerSettings;
  readonly event: ApprovalAnsweredEvent;
  readonly approval: PendingApproval;
}

const runResultTurn = Effect.fnUntraced(function* runResultTurn({
  ownerId,
  settings,
  event,
  approval,
}: ApprovalResult) {
  const inbox = yield* Inbox;
  const { behavior } = settings;
  const tools = yield* toolsOfApproval(settings, approval, event.eventId);
  if (Option.isNone(tools)) {
    yield* approvalPathLog({
      pendingApprovalId: approval.pendingApprovalId,
      step: "result_turn_without_tools",
      toolName: approval.toolName,
    });
    yield* inbox.markDone([event]);
    return;
  }
  const openApprovals = yield* openApprovalsSection;
  const channel = yield* Channel;
  const result = yield* runModelTurn({
    ownerId,
    behavior,
    session: mainConversation,
    kind: {
      task: "reply",
      event,
      inputs: [approvalResultInput(approval)],
      instructions: [
        staySilentSection,
        reactSectionFor(channel.reactionChoices),
      ],
      tools: tools.value,
      trustLevel: approval.trustLevel,
      approvals: { _tag: "AskOwner" },
      needsTextReply: true,
      prepare: Effect.succeed({
        situation: openApprovals.situation,
        listsUntrustedPendingApproval:
          openApprovals.listsUntrustedPendingApproval,
        lateText: (text: string) => text,
      }),
      traceOf: (model) => traceOf({ event, ...model }),
    },
  }).pipe(
    whileAcknowledging(event.conversationId, behavior.typingRepeatMillis)
  );
  yield* settleResultTurn(event, result);
});

export const answerWithApprovalResult = Effect.fnUntraced(
  function* answerWithApprovalResult(result: ApprovalResult) {
    const settled = yield* settleFromJournal(
      result.event,
      approvalResultRecovery(result.approval)
    );
    if (settled === "unanswered") {
      yield* runResultTurn(result);
    }
  }
);
