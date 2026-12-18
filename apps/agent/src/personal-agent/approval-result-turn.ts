import type { JSONValue, ModelMessage, ToolResultPart } from "ai";
import { Effect, Option } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import { approvalPathLog } from "../approval/approval-log.ts";
import {
  approvedCallsOf,
  hasEndedRun,
  holdsStoredActions,
  isBatch,
  selectedChoiceOf,
  toolNamesOf,
} from "../approval/pending-approval.ts";
import type {
  ApprovedToolCall,
  CallApproval,
  PendingApproval,
  StoredActionsApproval,
} from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { ProposalActionRuns } from "../approval/proposal-action-runs.ts";
import {
  batchSummaryOf,
  callsOfBatch,
  proposalSummaryOf,
  actionsInState,
} from "../approval/proposal.ts";
import type { ProposalRun } from "../approval/proposal.ts";
import { Channel } from "../channels/channel.ts";
import { answerWithForgetReply } from "../forget/forget-reply.ts";
import { answerTextOf } from "../mcp/mcp-server-question.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { storedCallNameOf } from "../settings/settings-names.ts";
import { Redactor } from "../tracing/redactor.ts";
import { whileAcknowledging } from "./acknowledge.ts";
import { toolsOfApproval } from "./approved-call.ts";
import type { ApprovalAnswerSettings } from "./approved-call.ts";
import { answerWithCheckInReply } from "./check-in-reply.ts";
import { fail, failureNoticeText, failWithNotice } from "./delivery.ts";
import { Inbox } from "./inbox.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";
import { mainConversationInstructions } from "./main-conversation-instructions.ts";
import type { ModelTurnResult } from "./model-turn-result.ts";
import { runModelTurn } from "./model-turn.ts";
import { openApprovalsSection } from "./open-approvals-section.ts";
import { unconfirmedToolMessage } from "./recorded-tool.ts";
import type { FailureKind } from "./storage-values.ts";
import { storedToolNameOf } from "./tool-steps.ts";
import { TurnProgress } from "./turn-progress.ts";
import { traceOf } from "./turn-record.ts";
import { settleFromJournal } from "./turn-recovery.ts";
import { mainConversation } from "./turn-session.ts";
import { answerWithWatchReply } from "./watch-reply.ts";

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
    callId,
    toolName,
    frozenInput,
  }: Pick<ApprovedToolCall, "callId" | "toolName" | "frozenInput">,
  outcome: ApprovalRunOutcome
): readonly ModelMessage[] => [
  {
    role: "assistant",
    content: [
      {
        type: "tool-call",
        toolCallId: callId,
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
        toolCallId: callId,
        toolName,
        output: outputOfRun(outcome),
      },
    ],
  },
];

export const recordApprovedCallSteps = Effect.fnUntraced(
  function* recordApprovedCallSteps(
    eventId: string,
    call: ApprovedToolCall,
    outcome: ApprovalRunOutcome
  ) {
    const progress = yield* TurnProgress;
    const redactor = yield* Redactor;
    yield* progress.recordSteps(
      eventId,
      approvedCallSteps(call, outcome).map((message) =>
        redactor.redactMessage(message)
      )
    );
  }
);

const textForModel = (
  text: string,
  trustLevel: PendingApproval["trustLevel"]
) => (trustLevel === "untrusted" ? markUntrustedContent(text) : text);

export const serverAnswerResultLine =
  "Code sent the call to the service again once, with this answer. The call and its outcome follow. Tell the Owner what happened, from that outcome only. If the service reports that the Owner denied it, do not try the action again with another write tool.";

type CallResultSubject = Pick<
  CallApproval,
  | "pendingApprovalId"
  | "kind"
  | "toolName"
  | "frozenInput"
  | "summary"
  | "trustLevel"
  | "serverAnswer"
  | "serverQuestion"
>;

type ProposalResultSubject = Pick<
  StoredActionsApproval,
  "pendingApprovalId" | "kind" | "proposal" | "selectedChoice" | "trustLevel"
>;

const openingOf = (approval: CallResultSubject) => {
  const tool = storedCallNameOf({
    toolName: storedToolNameOf(approval.toolName),
    frozenInput: approval.frozenInput,
  });
  const { serverAnswer, serverQuestion } = approval;
  return serverAnswer === null || serverQuestion === null
    ? `The Owner approved Approval ${approval.pendingApprovalId} (${tool}):`
    : `The Owner answered Server Question ${approval.pendingApprovalId} (${tool}) with ${answerTextOf(serverQuestion, serverAnswer)}:`;
};

const callResultLinesOf = (approval: CallResultSubject) => [
  openingOf(approval),
  textForModel(approval.summary, approval.trustLevel),
  approval.serverAnswer === null
    ? "Code ran the approved call once. The call and its outcome follow. Tell the Owner what happened, from that outcome only."
    : serverAnswerResultLine,
];

export const unrunActionsOpening =
  "Code stopped before these actions, so they did not run. Tell the Owner that they did not run:";

export const skippedActionsOpening =
  "The Owner unticked these actions, so code did not run them. Do not run or offer them again unless the Owner asks:";

const actionLinesInState = (
  { proposal, trustLevel }: ProposalResultSubject,
  run: ProposalRun | undefined,
  { state, opening }: { state: "not_run" | "skipped"; opening: string }
) => {
  const actions = run === undefined ? [] : actionsInState(proposal, run, state);
  return actions.length === 0
    ? []
    : [
        opening,
        textForModel(
          actions.map(({ summary }) => `- ${summary}`).join("\n"),
          trustLevel
        ),
      ];
};

const unrunActionLinesOf = (
  subject: ProposalResultSubject,
  run: ProposalRun | undefined
) =>
  actionLinesInState(subject, run, {
    state: "not_run",
    opening: unrunActionsOpening,
  });

const approvedBatchOpeningOf = (
  { pendingApprovalId, proposal }: ProposalResultSubject,
  run: ProposalRun | undefined
) => {
  const total = callsOfBatch(proposal).length;
  const skipped =
    run === undefined ? 0 : actionsInState(proposal, run, "skipped").length;
  return skipped === 0
    ? `The Owner approved your Batch ${pendingApprovalId}, ${total} calls that waited for Approval:`
    : `The Owner approved ${total - skipped} of the ${total} calls of your Batch ${pendingApprovalId} that waited for Approval:`;
};

const batchResultLinesOf = (
  batch: ProposalResultSubject,
  run: ProposalRun | undefined
) => [
  approvedBatchOpeningOf(batch, run),
  textForModel(batchSummaryOf(batch.proposal), batch.trustLevel),
  "Code ran the calls in order, each at most once, and stopped at the first call that did not succeed. The calls that ran and their outcomes follow. Tell the Owner what happened, from those outcomes only.",
  ...unrunActionLinesOf(batch, run),
  ...actionLinesInState(batch, run, {
    state: "skipped",
    opening: skippedActionsOpening,
  }),
];

const proposalResultLinesOf = (
  proposal: ProposalResultSubject,
  run: ProposalRun | undefined
) => {
  if (isBatch(proposal)) {
    return batchResultLinesOf(proposal, run);
  }
  const choice = selectedChoiceOf(proposal);
  return [
    `The Owner tapped a button of your Proposal ${proposal.pendingApprovalId}:`,
    textForModel(
      proposalSummaryOf({ choices: choice === undefined ? [] : [choice] }),
      proposal.trustLevel
    ),
    "Code ran the actions of that button in order, each at most once. The calls that ran and their outcomes follow. Tell the Owner what happened, from those outcomes only.",
    ...unrunActionLinesOf(proposal, run),
  ];
};

export const approvalResultInput = (
  approval: CallResultSubject | ProposalResultSubject,
  run?: ProposalRun
): ModelMessage => ({
  role: "user",
  content: (holdsStoredActions(approval)
    ? proposalResultLinesOf(approval, run)
    : callResultLinesOf(approval)
  ).join("\n"),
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
    Option.filter(hasEndedRun)
  );
});

const approvalResultRecovery = (
  approval: PendingApproval,
  input: ModelMessage
) => ({
  turnKind: "reply" as const,
  resumeUnsent: () => Effect.succeed("unanswered" as const),
  failureNoticeText: (kind: FailureKind | undefined) =>
    Effect.succeed(failureNoticeText(kind)),
  session: mainConversation,
  trustLevel: approval.trustLevel,
  inputs: [input],
  keepsDraftsOfToolCalls: approvedCallsOf(approval).map(({ callId }) => callId),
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

const runResultTurn = Effect.fnUntraced(function* runResultTurn(
  { ownerId, settings, event, approval }: ApprovalResult,
  input: ModelMessage
) {
  const inbox = yield* Inbox;
  const { behavior } = settings;
  const tools = yield* toolsOfApproval(settings, approval, event.eventId);
  if (Option.isNone(tools)) {
    yield* approvalPathLog({
      pendingApprovalId: approval.pendingApprovalId,
      step: "result_turn_without_tools",
      toolName: toolNamesOf(approval).join(", "),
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
      inputs: [input],
      instructions: mainConversationInstructions(channel.reactionChoices),
      tools: tools.value,
      trustLevel: approval.trustLevel,
      approvals: { _tag: "AskOwner" },
      needsTextReply: true,
      prepare: Effect.succeed({
        situation: openApprovals.situation,
        carriedSituation: openApprovals.carriedSituation,
        gotUntrustedFileText: approval.fromFileText,
        listsFileTextPendingApproval:
          openApprovals.listsFileTextPendingApproval,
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
    const actionRuns = yield* ProposalActionRuns;
    const input = approvalResultInput(
      result.approval,
      yield* actionRuns.endedRunOf(result.approval)
    );
    if (
      yield* answerWithForgetReply({
        event: result.event,
        approval: result.approval,
      })
    ) {
      return;
    }
    if (
      yield* answerWithCheckInReply({
        event: result.event,
        approval: result.approval,
      })
    ) {
      return;
    }
    if (
      yield* answerWithWatchReply({
        event: result.event,
        approval: result.approval,
      })
    ) {
      return;
    }
    const settled = yield* settleFromJournal(
      result.event,
      approvalResultRecovery(result.approval, input)
    );
    if (settled === "unanswered") {
      yield* runResultTurn(result, input);
    }
  }
);
