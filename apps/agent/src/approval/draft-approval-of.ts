import { isBatch, isChoiceProposal } from "./pending-approval.ts";
import type { PendingApproval } from "./pending-approval.ts";
import type { DraftApproval } from "./pending-approvals.ts";

export const draftApprovalOf = (row: PendingApproval): DraftApproval => {
  const shared = {
    pendingApprovalId: row.pendingApprovalId,
    ...(row.reviewerReason === null
      ? {}
      : { reviewerReason: row.reviewerReason }),
  };
  if (isBatch(row)) {
    return { pendingApprovalId: row.pendingApprovalId, batch: row.proposal };
  }
  if (isChoiceProposal(row)) {
    return { ...shared, proposal: row.proposal };
  }
  return {
    ...shared,
    summary: row.summary,
    ...(row.shortLine === null ? {} : { shortLine: row.shortLine }),
    ...(row.ownerSummary === null ? {} : { ownerSummary: row.ownerSummary }),
    ...(row.grantTarget === null ? {} : { alwaysFor: row.grantTarget }),
    ...(row.answerLabels === null ? {} : { answerLabels: row.answerLabels }),
    ...(row.serverQuestion === null
      ? {}
      : { serverQuestion: row.serverQuestion }),
  };
};
