import { Option } from "effect";
import type { DateTime } from "effect";

import { closureOf } from "./approval-status.ts";
import type { Closure } from "./approval-status.ts";
import { isProposal } from "./pending-approval.ts";
import type { PendingApproval } from "./pending-approval.ts";

export interface WithdrawalRequest {
  readonly eventId: string;
  readonly pendingApprovalId: string;
}

export type WithdrawalRefusal = "not_an_open_proposal" | Closure;

export const withdrawalRefusalOf = (
  approval: Option.Option<PendingApproval>,
  now: DateTime.Utc
): WithdrawalRefusal | undefined =>
  Option.isNone(approval) ||
  !isProposal(approval.value) ||
  approval.value.state === "draft"
    ? "not_an_open_proposal"
    : closureOf(approval.value, now);
