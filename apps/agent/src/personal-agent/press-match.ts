import type { DateTime } from "effect";
import { Option } from "effect";

import { lateNoticeOf } from "../approval/approval-status.ts";
import {
  isRunnableSelection,
  selectedLineCountOf,
  unknownLinesNotice,
} from "../approval/line-selection.ts";
import { isBatch, isChoiceProposal } from "../approval/pending-approval.ts";
import type {
  Batch,
  CallApproval,
  ChoiceProposal,
  PendingApproval,
} from "../approval/pending-approval.ts";
import { callsOfBatch } from "../approval/proposal.ts";
import { serverAnswerOf } from "../mcp/mcp-server-question.ts";
import type { AnsweredServerQuestion } from "../model-gateway/agent-tool.ts";
import type { ApprovedRun } from "./approved-call.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";

const approvalAnswers: ReadonlySet<string> = new Set(["approve", "reject"]);

const serverAnswerOfPress = (
  event: ApprovalAnsweredEvent,
  approval: CallApproval
): AnsweredServerQuestion | undefined => {
  if (approval.serverQuestion === null) {
    return undefined;
  }
  const answer = serverAnswerOf(approval.serverQuestion, event);
  return answer === undefined
    ? undefined
    : { question: approval.serverQuestion, answer };
};

export interface MatchedPress {
  readonly _tag: "Matches";
  readonly run: ApprovedRun;
  readonly runsCalls: boolean;
  readonly selectedChoice?: number;
  readonly lineSelection?: number;
  readonly selectionSize?: number;
}

type PressMatch = MatchedPress | { readonly _tag: "OtherKind" };

const otherKind: PressMatch = { _tag: "OtherKind" };

const matched = (
  event: ApprovalAnsweredEvent,
  runsCalls: boolean,
  serverAnswer?: AnsweredServerQuestion
): MatchedPress => ({
  _tag: "Matches",
  run: { answerEventId: event.eventId, serverAnswer },
  runsCalls,
});

const proposalPressMatchOf = (
  event: ApprovalAnsweredEvent,
  { proposal }: ChoiceProposal
): PressMatch => {
  if (event.answer === "reject") {
    return matched(event, false);
  }
  const { answer, choice: selectedChoice } = event;
  if (answer !== "choose" || selectedChoice === undefined) {
    return otherKind;
  }
  const choice = proposal.choices[selectedChoice];
  return choice === undefined
    ? otherKind
    : { ...matched(event, choice.actions.length > 0), selectedChoice };
};

const batchSelection = 0;

const batchPressMatchOf = (
  event: ApprovalAnsweredEvent,
  { proposal }: Batch
): PressMatch => {
  if (event.answer === "reject") {
    return matched(event, false);
  }
  if (event.answer !== "approve") {
    return otherKind;
  }
  const approved = {
    ...matched(event, true),
    selectedChoice: batchSelection,
  };
  const { lineSelection } = event;
  if (lineSelection === undefined) {
    return approved;
  }
  const lineCount = callsOfBatch(proposal).length;
  return isRunnableSelection(lineSelection, lineCount)
    ? {
        ...approved,
        lineSelection,
        selectionSize: selectedLineCountOf(lineSelection, lineCount),
      }
    : otherKind;
};

const selectsUnknownLines = (
  { lineSelection }: Pick<ApprovalAnsweredEvent, "lineSelection">,
  approval: PendingApproval
) =>
  lineSelection !== undefined &&
  isBatch(approval) &&
  !isRunnableSelection(lineSelection, callsOfBatch(approval.proposal).length);

export const pressNoticeOf = (
  event: Pick<ApprovalAnsweredEvent, "lineSelection">,
  approval: Option.Option<PendingApproval>,
  now: DateTime.Utc
): string | undefined =>
  lateNoticeOf(approval, now) ??
  (Option.isSome(approval) && selectsUnknownLines(event, approval.value)
    ? unknownLinesNotice
    : undefined);

export const pressMatchOf = (
  event: ApprovalAnsweredEvent,
  approval: PendingApproval
): PressMatch => {
  if (isBatch(approval)) {
    return batchPressMatchOf(event, approval);
  }
  if (event.lineSelection !== undefined) {
    return otherKind;
  }
  if (isChoiceProposal(approval)) {
    return proposalPressMatchOf(event, approval);
  }
  const runsCalls = event.answer !== "reject";
  if (event.answer === "always") {
    return approval.kind === "approval" &&
      approval.grantTarget !== null &&
      approval.grantBounds !== null
      ? matched(event, runsCalls)
      : otherKind;
  }
  if (approval.kind === "approval" || approval.kind === "forget_plan") {
    return approvalAnswers.has(event.answer)
      ? matched(event, runsCalls)
      : otherKind;
  }
  const serverAnswer = serverAnswerOfPress(event, approval);
  return serverAnswer === undefined
    ? otherKind
    : matched(event, runsCalls, serverAnswer);
};
