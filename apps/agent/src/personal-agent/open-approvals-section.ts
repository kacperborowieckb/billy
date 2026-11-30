import { Effect } from "effect";

import { openApprovals } from "../approval/open-approvals.ts";
import {
  approvalLineOf,
  isChoiceProposal,
} from "../approval/pending-approval.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { markUntrustedContent } from "../notes/note.ts";

const sourceOf = (approval: PendingApproval) => {
  if (isChoiceProposal(approval)) {
    return "your Proposal";
  }
  return approval.kind === "server_question"
    ? `${approval.toolName}, a question of the service`
    : approval.toolName;
};

const openApprovalLine = (approval: PendingApproval) => {
  const line = approvalLineOf(approval);
  return `- ${approval.pendingApprovalId} (${sourceOf(approval)}): ${approval.trustLevel === "untrusted" ? markUntrustedContent(line) : line}`;
};

export const openApprovalsSection = Effect.gen(
  function* openApprovalsSectionEffect() {
    const open = yield* openApprovals;
    return {
      situation:
        open.length === 0
          ? []
          : [
              [
                "These Approvals wait for the Owner. Each one has buttons in the chat. Do not draft the same change again. The Owner answers only with the buttons: a typed yes or no does not answer an Approval. When the Owner types yes, say that they must tap the button.",
                ...open.map(openApprovalLine),
              ].join("\n"),
            ],
      listsUntrustedPendingApproval: open.some(
        ({ trustLevel }) => trustLevel === "untrusted"
      ),
    };
  }
);
