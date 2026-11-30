import { Effect } from "effect";

import type { SideSessionRunOrigin } from "../approval/approval-origin.ts";
import { shownSummaryOf } from "../approval/approval-summary.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ApprovalRequest } from "../channels/channel.ts";
import { shownServerQuestionOf } from "../mcp/mcp-server-question-text.ts";
import type { ApprovalAsking } from "./approval-step.ts";
import { react } from "./delivery-reaction.ts";
import { sendWithApprovals } from "./delivery-send.ts";
import { send } from "./delivery.ts";
import type { InboxEvent } from "./inbox.ts";
import type { ReactionOutcome } from "./turn-record.ts";

export type TurnApprovals =
  | { readonly _tag: "AskOwner" }
  | { readonly _tag: "Propose"; readonly origin: SideSessionRunOrigin };

export const approvalAskingOf = (
  behavior: BehaviorConfig,
  approvals: TurnApprovals | undefined
): ApprovalAsking => {
  if (approvals === undefined) {
    return { _tag: "Unavailable" };
  }
  const expiryMillis = behavior.pendingApprovalExpiryMillis;
  return approvals._tag === "AskOwner"
    ? { _tag: "AskOwner", expiryMillis }
    : {
        _tag: "Propose",
        origin: approvals.origin,
        expiryMillis,
        maxProposals: behavior.maxProposalsPerRun,
      };
};

const approvalRequestsOf = (
  drafts: readonly DraftApproval[]
): readonly [ApprovalRequest, ...ApprovalRequest[]] | undefined => {
  const [first, ...rest] = drafts.map(
    ({ reviewerReason, pendingApprovalId, serverQuestion, ...draft }) => ({
      pendingApprovalId,
      ...shownSummaryOf(draft),
      ...(reviewerReason === undefined ? {} : { reviewerReason }),
      ...(serverQuestion === undefined
        ? {}
        : { serverQuestion: shownServerQuestionOf(serverQuestion) }),
    })
  );
  return first === undefined ? undefined : [first, ...rest];
};

interface TurnOutcomeDelivery {
  readonly event: InboxEvent;
  readonly text: string;
  readonly drafts: readonly DraftApproval[];
  readonly reaction: ReactionOutcome | undefined;
  readonly replyTo: InboxEvent;
}

const sendWithDrafts = Effect.fnUntraced(function* sendWithDrafts(
  { event, text, replyTo }: TurnOutcomeDelivery,
  approvals: readonly [ApprovalRequest, ...ApprovalRequest[]]
) {
  const pendingApprovals = yield* PendingApprovals;
  const delivery = yield* sendWithApprovals({
    event,
    text,
    approvals,
    replyTo,
  });
  if (delivery._tag === "Failed") {
    yield* pendingApprovals.dropDrafts(event.eventId);
  }
  return delivery;
});

export const deliverTurnOutcome = (outcome: TurnOutcomeDelivery) => {
  const approvals = approvalRequestsOf(outcome.drafts);
  if (approvals !== undefined) {
    return sendWithDrafts(outcome, approvals);
  }
  const { event, text, reaction, replyTo } = outcome;
  return reaction === undefined
    ? send(event, text, replyTo)
    : react(event, reaction.emoji, replyTo);
};
