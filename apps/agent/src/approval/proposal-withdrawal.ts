import { Option } from "effect";
import type { DateTime } from "effect";

import { isFormCard } from "../form-send/form-approvals.ts";
import { closureOf } from "./approval-status.ts";
import type { Closure } from "./approval-status.ts";
import { isBatch, isProposal } from "./pending-approval.ts";
import type { PendingApproval } from "./pending-approval.ts";

export interface WithdrawalRequest {
  readonly eventId: string;
  readonly pendingApprovalId: string;
}

export type WithdrawalRefusal = "not_an_open_proposal" | Closure;

export const isWithdrawable = (approval: PendingApproval) =>
  !isFormCard(approval) && (isProposal(approval) || isBatch(approval));

export const withdrawalRefusalOf = (
  approval: Option.Option<PendingApproval>,
  now: DateTime.Utc
): WithdrawalRefusal | undefined =>
  Option.isNone(approval) ||
  !isWithdrawable(approval.value) ||
  approval.value.state === "draft"
    ? "not_an_open_proposal"
    : closureOf(approval.value, now);
