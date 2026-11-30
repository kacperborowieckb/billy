import { Effect } from "effect";

import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
import { draftCallApproval, noSummaryRefusal } from "./draft-approval.ts";
import type { ApprovalDrafting, DraftOutcome } from "./draft-approval.ts";
import { draftChoiceProposal } from "./draft-proposal.ts";

export const draftApproval = (
  drafting: ApprovalDrafting,
  call: ApprovalRequestedCall
) => {
  const tool = toolNamed(drafting.tools, call.name);
  if (tool === undefined) {
    return Effect.succeed<DraftOutcome>({
      _tag: "Refused",
      reason: noSummaryRefusal,
    });
  }
  return tool.offeredActionTools === undefined
    ? draftCallApproval(drafting, tool, call)
    : draftChoiceProposal(drafting, tool.offeredActionTools, call);
};
