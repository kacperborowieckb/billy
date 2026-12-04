import { isBatch, isChoiceProposal } from "../approval/pending-approval.ts";
import type {
  CallApproval,
  ChoiceProposal,
  PendingApproval,
} from "../approval/pending-approval.ts";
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

const batchPressMatchOf = (event: ApprovalAnsweredEvent): PressMatch => {
  if (event.answer === "reject") {
    return matched(event, false);
  }
  return event.answer === "approve"
    ? { ...matched(event, true), selectedChoice: batchSelection }
    : otherKind;
};

export const pressMatchOf = (
  event: ApprovalAnsweredEvent,
  approval: PendingApproval
): PressMatch => {
  if (isBatch(approval)) {
    return batchPressMatchOf(event);
  }
  if (isChoiceProposal(approval)) {
    return proposalPressMatchOf(event, approval);
  }
  const runsCalls = event.answer !== "reject";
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
