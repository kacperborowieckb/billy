import { Effect, Option } from "effect";

import { statusOfApproval } from "../approval/approval-status.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { ProposalActionRuns } from "../approval/proposal-action-runs.ts";
import { approvalStatusRowOf } from "./approval-status-row.ts";
import { Conversation } from "./conversation.ts";

export const appendApprovalStatus = Effect.fnUntraced(
  function* appendApprovalStatus(eventId: string, pendingApprovalId: string) {
    const pendingApprovals = yield* PendingApprovals;
    const conversation = yield* Conversation;
    const answered = yield* pendingApprovals.byId(pendingApprovalId);
    if (Option.isNone(answered)) {
      return;
    }
    const status = statusOfApproval(answered.value);
    if (status !== undefined) {
      const actionRuns = yield* ProposalActionRuns;
      yield* conversation.append({
        eventId,
        recordedAs: `${eventId}:approval-status`,
        rows: [
          approvalStatusRowOf(
            answered.value,
            status,
            yield* actionRuns.endedRunOf(answered.value)
          ),
        ],
      });
    }
  }
);
