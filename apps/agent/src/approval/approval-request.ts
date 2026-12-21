import type { ApprovalRequest, ShownProposal } from "../channels/channel.ts";
import { shownServerQuestionOf } from "../mcp/mcp-server-question-text.ts";
import { shownSummaryOf } from "./approval-summary.ts";
import type { DraftApproval } from "./pending-approvals.ts";
import {
  isQuickOffer,
  shownBatchLinesOf,
  shownBatchSummaryOf,
  shownProposalLinesOf,
} from "./proposal.ts";
import type { ProposalOffer, ProposalRun } from "./proposal.ts";

const shownProposalOf = (offer: ProposalOffer): ShownProposal => {
  const choiceLabels = offer.choices.map(({ name }) => name);
  if (offer.cardText !== undefined) {
    return { choiceLabels, offersReject: false, offersDetails: false };
  }
  const quick = isQuickOffer(offer);
  return {
    choiceLabels,
    offersReject: !quick && offer.choices.length === 1,
    offersDetails: !quick,
  };
};

export const approvalRequestOf = (
  draft: DraftApproval,
  run?: ProposalRun
): ApprovalRequest => {
  if (draft.batch !== undefined) {
    const batchLines = shownBatchLinesOf(draft.batch, run);
    return {
      pendingApprovalId: draft.pendingApprovalId,
      summary: shownBatchSummaryOf(batchLines),
      isBatch: true,
      batchLines,
    };
  }
  const { pendingApprovalId, reviewerReason } = draft;
  const shared = {
    pendingApprovalId,
    ...(reviewerReason === undefined ? {} : { reviewerReason }),
  };
  if (draft.proposal !== undefined) {
    return {
      ...shared,
      summary:
        draft.proposal.cardText ?? shownProposalLinesOf(draft.proposal, run),
      proposal: shownProposalOf(draft.proposal),
    };
  }
  const { serverQuestion, answerLabels, alwaysFor } = draft;
  return {
    ...shared,
    ...(alwaysFor === undefined ? {} : { alwaysFor }),
    ...shownSummaryOf(draft),
    ...(answerLabels === undefined ? {} : { answerLabels }),
    ...(serverQuestion === undefined
      ? {}
      : { serverQuestion: shownServerQuestionOf(serverQuestion) }),
  };
};
