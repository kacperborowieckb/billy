import { DateTime, Option } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import {
  maxShownValueCodeLength,
  answerTextOf,
} from "../mcp/mcp-server-question.ts";
import { callNameOf } from "../settings/settings-names.ts";
import { quoted, shortenedTo } from "./approval-summary.ts";
import { selectedLineCountOf } from "./line-selection.ts";
import {
  isBatch,
  isChoiceProposal,
  selectedChoiceOf,
} from "./pending-approval.ts";
import type {
  Batch,
  CallApproval,
  ChoiceProposal,
  PendingApproval,
} from "./pending-approval.ts";
import {
  batchIdentitiesOf,
  proposalSummaryOf,
  batchSummaryLinesOf,
  callsOfBatch,
  maxCallsPerBatch,
  callNamesOfOffer,
} from "./proposal.ts";
import type { ProposalRun } from "./proposal.ts";

export const expiredNotice = "This expired";

export const alreadyAnsweredNotice = "This was already answered";

export const withdrawnNotice = "This was withdrawn";

export const doneStatus = "Approved, done";

export const rejectedStatus = "Rejected";

export const expiredStatus = "Expired";

const failedStatusPrefix = "Approved, but it failed: ";

export const maxFailureReasonLength = 200;

const boundedReason = (reason: string) =>
  shortenedTo(maxFailureReasonLength, reason);

const failedStatusWithoutReason = "Approved, but it failed";

const serverFailedInfix = ", but it failed: ";

const statusWithoutReason = (status: string) => {
  if (status.startsWith(failedStatusPrefix)) {
    return failedStatusWithoutReason;
  }
  const serverFailure = status.indexOf(serverFailedInfix);
  return serverFailure === -1
    ? status
    : `${status.slice(0, serverFailure)}, but it failed`;
};

export const failedStatus = (reason: string) =>
  `${failedStatusPrefix}${boundedReason(reason)}`;

export const unconfirmedStatus =
  "Approved, but it is not confirmed that it ran";

export const approvedStatus = "Approved";

export const askedStatus = "Approved, the service asks a question";

export const declinedStatus = "Declined";

export const withdrawnStatus = "Withdrawn";

export const selectedStatusOf = (choiceName: string) =>
  `Selected ${quoted(choiceName)}`;

const answeredPrefixOf = (valueCode: string) => `Answered ${valueCode}`;

const maxAnsweredPrefixLength = answeredPrefixOf(
  "x".repeat(maxShownValueCodeLength)
).length;

const answerPlaces: Readonly<Record<ChannelName, string>> = {
  telegram: " in Telegram",
  app: " in the app",
};

const maxAnswerPlaceLength = Math.max(
  ...Object.values(answerPlaces).map(({ length }) => length)
);

const selectedOfTotalText = (selected: number, total: number) =>
  ` ${selected} of ${total}`;

export const maxStatusLength =
  failedStatusPrefix.length +
  selectedOfTotalText(maxCallsPerBatch, maxCallsPerBatch).length +
  maxAnswerPlaceLength +
  maxFailureReasonLength;

export const maxServerQuestionStatusLength =
  maxAnsweredPrefixLength +
  maxAnswerPlaceLength +
  serverFailedInfix.length +
  maxFailureReasonLength;

type AnswerPlaceSubject = Pick<
  PendingApproval,
  "channel" | "channelMessageId" | "answeredChannel"
>;

const answerPlaceOf = ({
  channel,
  channelMessageId,
  answeredChannel,
}: AnswerPlaceSubject) =>
  channelMessageId === null ||
  answeredChannel === null ||
  answeredChannel === channel
    ? ""
    : answerPlaces[answeredChannel];

const answerVerbPattern = /^(?:Approved|Rejected)/u;

const placedStatusOf = (approval: AnswerPlaceSubject, status: string) =>
  status.replace(answerVerbPattern, `$&${answerPlaceOf(approval)}`);

const selectionStatusOf = (batch: Batch, status: string) => {
  const total = callsOfBatch(batch.proposal).length;
  const selected =
    batch.lineSelection === null
      ? total
      : selectedLineCountOf(batch.lineSelection, total);
  return selected === total
    ? status
    : status.replace(
        answerVerbPattern,
        `$&${selectedOfTotalText(selected, total)}`
      );
};

const statusOfState: Readonly<
  Record<Exclude<PendingApproval["state"], "failed">, string | undefined>
> = {
  draft: undefined,
  pending: undefined,
  approved: approvedStatus,
  rejected: rejectedStatus,
  expired: expiredStatus,
  executed: doneStatus,
  unconfirmed: unconfirmedStatus,
  asked: askedStatus,
  withdrawn: withdrawnStatus,
};

interface AnsweredWording {
  readonly prefix: string;
  readonly asked: string;
}

const answeredStatusOf = (
  approval: Pick<PendingApproval, "state" | "result">,
  { prefix, asked }: AnsweredWording
) => {
  switch (approval.state) {
    case "draft":
    case "pending": {
      return;
    }
    case "expired": {
      return expiredStatus;
    }
    case "withdrawn": {
      return withdrawnStatus;
    }
    case "executed": {
      return `${prefix}, done`;
    }
    case "failed": {
      return `${prefix}${serverFailedInfix}${boundedReason(approval.result ?? "no reason")}`;
    }
    case "unconfirmed": {
      return `${prefix}, but it is not confirmed that it ran`;
    }
    case "asked": {
      return `${prefix}, ${asked}`;
    }
    default: {
      return prefix;
    }
  }
};

const serverQuestionStatusOf = (approval: CallApproval) => {
  const { serverAnswer, serverQuestion } = approval;
  const place = answerPlaceOf(approval);
  if (serverAnswer?.action === "decline") {
    return approval.state === "expired"
      ? expiredStatus
      : `${declinedStatus}${place}`;
  }
  const answered =
    serverAnswer === null || serverQuestion === null
      ? "Answered"
      : answeredPrefixOf(answerTextOf(serverQuestion, serverAnswer));
  return answeredStatusOf(approval, {
    prefix: `${answered}${place}`,
    asked: "the service asks again",
  });
};

const unselectedStatusOf = (state: PendingApproval["state"]) =>
  state === "failed" ? undefined : statusOfState[state];

const proposalStatusOf = (proposal: ChoiceProposal) => {
  const choice = selectedChoiceOf(proposal);
  if (choice === undefined) {
    const status = unselectedStatusOf(proposal.state);
    return status === undefined ? undefined : placedStatusOf(proposal, status);
  }
  return answeredStatusOf(proposal, {
    prefix: `${selectedStatusOf(choice.name)}${answerPlaceOf(proposal)}`,
    asked: "the service asks a question",
  });
};

export const statusOfApproval = (approval: PendingApproval) => {
  if (isChoiceProposal(approval)) {
    return proposalStatusOf(approval);
  }
  if (approval.kind === "server_question") {
    return serverQuestionStatusOf(approval);
  }
  const status =
    approval.state === "failed"
      ? failedStatus(approval.result ?? "no reason")
      : statusOfState[approval.state];
  if (status === undefined) {
    return;
  }
  const placed = placedStatusOf(approval, status);
  return isBatch(approval) ? selectionStatusOf(approval, placed) : placed;
};

const lowerFirst = (text: string) =>
  `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

const nounOf = (kind: CallApproval["kind"]) =>
  kind === "server_question" ? "Server Question" : "Approval";

type CallEntrySubject = Pick<
  CallApproval,
  | "pendingApprovalId"
  | "kind"
  | "toolName"
  | "frozenInput"
  | "summary"
  | "trustLevel"
>;

type ProposalEntrySubject = Pick<
  ChoiceProposal,
  "pendingApprovalId" | "kind" | "proposal" | "selectedChoice" | "trustLevel"
>;

const unnamedSelectionOf = (proposal: ProposalEntrySubject, status: string) => {
  const choice = selectedChoiceOf(proposal);
  const unreasoned = statusWithoutReason(status);
  return choice === undefined
    ? unreasoned
    : unreasoned.replace(
        selectedStatusOf(choice.name),
        `Selected Choice ${(proposal.selectedChoice ?? 0) + 1}`
      );
};

const proposalEntryOf = (proposal: ProposalEntrySubject, status: string) => {
  const { pendingApprovalId } = proposal;
  return proposal.trustLevel === "untrusted"
    ? `Proposal ${pendingApprovalId} (${callNamesOfOffer(proposal.proposal).join(", ")}): ${lowerFirst(unnamedSelectionOf(proposal, status))}`
    : `Proposal ${pendingApprovalId} with ${proposalSummaryOf(proposal.proposal)}: ${lowerFirst(status)}`;
};

type BatchEntrySubject = Pick<
  Batch,
  "pendingApprovalId" | "kind" | "proposal" | "trustLevel"
>;

const batchEntryOf = (
  { pendingApprovalId, proposal, trustLevel }: BatchEntrySubject,
  status: string,
  run: ProposalRun | undefined
) =>
  trustLevel === "untrusted"
    ? `Batch ${pendingApprovalId} (${batchIdentitiesOf(pendingApprovalId, proposal, run)}): ${lowerFirst(statusWithoutReason(status))}`
    : `Batch for ${batchSummaryLinesOf(proposal, run).join("; ")}: ${lowerFirst(status)}`;

export const conversationEntryOf = (
  approval: CallEntrySubject | ProposalEntrySubject | BatchEntrySubject,
  status: string,
  run?: ProposalRun
) => {
  if (isBatch(approval)) {
    return batchEntryOf(approval, status, run);
  }
  if (isChoiceProposal(approval)) {
    return proposalEntryOf(approval, status);
  }
  const { pendingApprovalId, kind, summary, trustLevel } = approval;
  return trustLevel === "untrusted"
    ? `${nounOf(kind)} ${pendingApprovalId} (${callNameOf({ toolName: approval.toolName, input: approval.frozenInput })}): ${lowerFirst(statusWithoutReason(status))}`
    : `${nounOf(kind)} for ${summary}: ${lowerFirst(status)}`;
};

const hasExpired = (approval: PendingApproval, now: DateTime.Utc) =>
  approval.state === "expired" ||
  (approval.state === "pending" &&
    DateTime.isLessThanOrEqualTo(DateTime.makeUnsafe(approval.expiresAt), now));

export const shownStatusOf = (approval: PendingApproval, now: DateTime.Utc) =>
  hasExpired(approval, now) ? expiredStatus : statusOfApproval(approval);

export type Closure = "expired" | "withdrawn" | "answered";

export const closureOf = (
  approval: PendingApproval,
  now: DateTime.Utc
): Closure | undefined => {
  if (hasExpired(approval, now)) {
    return "expired";
  }
  if (approval.state === "withdrawn") {
    return "withdrawn";
  }
  return approval.state === "pending" ? undefined : "answered";
};

const lateNotices: Readonly<Record<Closure, string>> = {
  expired: expiredNotice,
  withdrawn: withdrawnNotice,
  answered: alreadyAnsweredNotice,
};

export const lateNoticeOf = (
  approval: Option.Option<PendingApproval>,
  now: DateTime.Utc
): string | undefined => {
  if (Option.isNone(approval)) {
    return alreadyAnsweredNotice;
  }
  const closure = closureOf(approval.value, now);
  return closure === undefined ? undefined : lateNotices[closure];
};
