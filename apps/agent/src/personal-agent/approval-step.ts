import { Effect } from "effect";

import type { SideSessionRunOrigin } from "../approval/approval-origin.ts";
import {
  approvalUnavailableRefusal,
  draftApproval,
  proposalLimitRefusal,
} from "../approval/draft-approval.ts";
import type {
  ApprovalDrafting,
  DraftOutcome,
} from "../approval/draft-approval.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import {
  proposalDecisionAfterReview,
  reviewStoppedReason,
} from "../approval/tool-gate.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
import type { CallReview } from "../model-gateway/tool-approval.ts";
import type { TrustLevel } from "../notes/note.ts";
import { approvalResultOf } from "./step-closing.ts";
import type { ClosingResult } from "./step-closing.ts";

export type ApprovalAsking =
  | { readonly _tag: "AskOwner"; readonly expiryMillis: number }
  | {
      readonly _tag: "Propose";
      readonly expiryMillis: number;
      readonly origin: SideSessionRunOrigin;
      readonly maxProposals: number;
    }
  | { readonly _tag: "Unavailable" };

interface ApprovalStep {
  readonly asking: ApprovalAsking;
  readonly turnEventId: string;
  readonly trustLevel: TrustLevel;
  readonly sourceConnections: readonly string[];
  readonly tools: AgentTools;
  readonly callReview: CallReview;
  readonly earlierDraftCount: number;
}

const refused = (reason: string) =>
  Effect.succeed<DraftOutcome>({ _tag: "Refused", reason });

const draftReviewedProposal = Effect.fnUntraced(function* draftReviewedProposal(
  callReview: CallReview,
  drafting: ApprovalDrafting,
  call: ApprovalRequestedCall
) {
  if (callReview.stopsTurn()) {
    return yield* refused(reviewStoppedReason);
  }
  const decision = proposalDecisionAfterReview(
    yield* callReview.verdictOf({
      toolCallId: call.callId,
      toolName: call.name,
      input: call.input,
    })
  );
  if (decision._tag === "Deny") {
    return yield* refused(decision.reason);
  }
  const { reviewerReason } = decision;
  return yield* draftApproval(
    drafting,
    reviewerReason === undefined ? call : { ...call, reviewerReason }
  );
});

const draftOrRefusal = (
  { asking, callReview, earlierDraftCount, ...turn }: ApprovalStep,
  call: ApprovalRequestedCall
) => {
  if (asking._tag === "Unavailable") {
    return refused(approvalUnavailableRefusal);
  }
  if (asking._tag === "AskOwner") {
    return draftApproval({ ...turn, expiryMillis: asking.expiryMillis }, call);
  }
  if (earlierDraftCount >= asking.maxProposals) {
    return refused(proposalLimitRefusal(asking.maxProposals));
  }
  const drafting = {
    ...turn,
    expiryMillis: asking.expiryMillis,
    origin: asking.origin,
  };
  return turn.trustLevel === "untrusted"
    ? draftReviewedProposal(callReview, drafting, call)
    : draftApproval(drafting, call);
};

export const answerApprovalRequests = Effect.fnUntraced(
  function* answerApprovalRequests(
    step: ApprovalStep,
    calls: readonly ApprovalRequestedCall[]
  ) {
    const drafts: DraftApproval[] = [];
    const results: ClosingResult[] = [];
    for (const call of calls) {
      const drafted = yield* draftOrRefusal(
        {
          ...step,
          earlierDraftCount: step.earlierDraftCount + drafts.length,
        },
        call
      );
      if (drafted._tag === "Drafted") {
        drafts.push(drafted.draft);
      }
      results.push(approvalResultOf(call, drafted));
    }
    return { drafts, results };
  }
);
