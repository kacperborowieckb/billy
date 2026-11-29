import { DateTime, Option } from "effect";

import {
  declineValueCode,
  maxShownValueCodeLength,
  valueCodeOf,
} from "../mcp/mcp-server-question.ts";
import type { PendingApproval } from "./pending-approvals.ts";

export const expiredNotice = "This expired";

export const alreadyAnsweredNotice = "This was already answered";

export const doneStatus = "Approved, done";

export const rejectedStatus = "Rejected";

export const expiredStatus = "Expired";

const failedStatusPrefix = "Approved, but it failed: ";

export const maxFailureReasonLength = 200;

const ellipsis = "...";

const boundedReason = (reason: string) => {
  if (reason.length <= maxFailureReasonLength) {
    return reason;
  }
  const cut = reason.slice(0, maxFailureReasonLength - ellipsis.length);
  return `${cut.isWellFormed() ? cut : cut.slice(0, -1)}${ellipsis}`;
};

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

const answeredPrefixOf = (valueCode: string) => `Answered ${valueCode}`;

const maxAnsweredPrefixLength = answeredPrefixOf(
  "x".repeat(maxShownValueCodeLength)
).length;

export const maxStatusLength =
  failedStatusPrefix.length + maxFailureReasonLength;

export const maxServerQuestionStatusLength =
  maxAnsweredPrefixLength + serverFailedInfix.length + maxFailureReasonLength;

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
};

const answeredStatusOf = (approval: PendingApproval, prefix: string) => {
  switch (approval.state) {
    case "draft":
    case "pending": {
      return;
    }
    case "expired": {
      return expiredStatus;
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
      return `${prefix}, the service asks again`;
    }
    default: {
      return prefix;
    }
  }
};

const serverQuestionStatusOf = (approval: PendingApproval) => {
  const valueCode =
    approval.serverAnswer === null
      ? undefined
      : valueCodeOf(approval.serverAnswer);
  if (valueCode === declineValueCode) {
    return approval.state === "expired" ? expiredStatus : declinedStatus;
  }
  return answeredStatusOf(
    approval,
    valueCode === undefined ? "Answered" : answeredPrefixOf(valueCode)
  );
};

export const statusOfApproval = (approval: PendingApproval) => {
  if (approval.kind === "server_question") {
    return serverQuestionStatusOf(approval);
  }
  return approval.state === "failed"
    ? failedStatus(approval.result ?? "no reason")
    : statusOfState[approval.state];
};

const lowerFirst = (text: string) =>
  `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

const nounOf = (kind: PendingApproval["kind"]) =>
  kind === "server_question" ? "Server Question" : "Approval";

export const conversationEntryOf = (
  {
    pendingApprovalId,
    kind,
    toolName,
    summary,
    trustLevel,
  }: Pick<
    PendingApproval,
    "pendingApprovalId" | "kind" | "toolName" | "summary" | "trustLevel"
  >,
  status: string
) =>
  trustLevel === "untrusted"
    ? `${nounOf(kind)} ${pendingApprovalId} (${toolName}): ${lowerFirst(statusWithoutReason(status))}`
    : `${nounOf(kind)} for ${summary}: ${lowerFirst(status)}`;

const hasExpired = (approval: PendingApproval, now: DateTime.Utc) =>
  approval.state === "expired" ||
  (approval.state === "pending" &&
    DateTime.isLessThanOrEqualTo(DateTime.makeUnsafe(approval.expiresAt), now));

export const shownStatusOf = (approval: PendingApproval, now: DateTime.Utc) =>
  hasExpired(approval, now) ? expiredStatus : statusOfApproval(approval);

export const lateNoticeOf = (
  approval: Option.Option<PendingApproval>,
  now: DateTime.Utc
): string | undefined => {
  if (Option.isNone(approval)) {
    return alreadyAnsweredNotice;
  }
  if (hasExpired(approval.value, now)) {
    return expiredNotice;
  }
  return approval.value.state === "pending" ? undefined : alreadyAnsweredNotice;
};
