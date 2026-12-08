import { Effect, Option } from "effect";

import type { PendingApproval } from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { replyWithCodeLine } from "./code-reply.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";

export const rejectReplyText = "Not sent. Tell me what to change.";

const isRejectedOwnerRequest = ({ state, kind, origin }: PendingApproval) =>
  state === "rejected" &&
  kind !== "choice_proposal" &&
  origin._tag === "OwnerMessageBurst";

export const answerWithRejectReply = Effect.fnUntraced(
  function* answerWithRejectReply(event: ApprovalAnsweredEvent) {
    const pendingApprovals = yield* PendingApprovals;
    const approval = yield* pendingApprovals.byId(event.pendingApprovalId);
    if (
      event.answer !== "reject" ||
      !Option.exists(approval, isRejectedOwnerRequest)
    ) {
      return false;
    }
    yield* replyWithCodeLine({
      event,
      recordedAs: "reject-reply",
      text: Effect.succeed(rejectReplyText),
    });
    return true;
  }
);
