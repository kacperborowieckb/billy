import { Effect } from "effect";

import type { SideSessionRunOrigin } from "../approval/approval-origin.ts";
import { approvalRequestOf } from "../approval/approval-request.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ApprovalRequest } from "../channels/channel.ts";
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
  const limits = {
    expiryMillis: behavior.pendingApprovalExpiryMillis,
    maxProposals: behavior.maxProposalsPerRun,
  };
  return approvals._tag === "AskOwner"
    ? { _tag: "AskOwner", ...limits }
    : { _tag: "Propose", origin: approvals.origin, ...limits };
};

const approvalRequestsOf = (
  drafts: readonly DraftApproval[]
): readonly [ApprovalRequest, ...ApprovalRequest[]] | undefined => {
  const [first, ...rest] = drafts.map((draft) => approvalRequestOf(draft));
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

const sendOrReact = (outcome: TurnOutcomeDelivery) => {
  const approvals = approvalRequestsOf(outcome.drafts);
  if (approvals !== undefined) {
    return sendWithDrafts(outcome, approvals);
  }
  const { event, text, reaction, replyTo } = outcome;
  return reaction === undefined
    ? send(event, text, replyTo)
    : react(event, reaction.emoji, replyTo);
};

export const deliverTurnOutcome = Effect.fnUntraced(
  function* deliverTurnOutcome(outcome: TurnOutcomeDelivery) {
    const pendingApprovals = yield* PendingApprovals;
    const drafts =
      outcome.drafts.length > 1
        ? yield* pendingApprovals.joinDrafts(
            outcome.event.eventId,
            outcome.drafts
          )
        : outcome.drafts;
    return yield* sendOrReact({ ...outcome, drafts });
  }
);
