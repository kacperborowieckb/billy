import { Effect, Option } from "effect";

import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
import { toolOfCall } from "../model-gateway/tool-of-call.ts";
import {
  draftCallApproval,
  noSummaryRefusal,
  shownAccessOf,
} from "./draft-approval.ts";
import type { ApprovalDrafting, DraftOutcome } from "./draft-approval.ts";
import { draftCodeOffer } from "./draft-code-offer.ts";
import { draftChoiceProposal } from "./draft-proposal.ts";

export const draftApproval = (
  drafting: ApprovalDrafting,
  call: ApprovalRequestedCall
) => {
  const tool = toolOfCall(drafting.tools, {
    toolName: call.name,
    input: call.input,
  });
  if (tool === undefined) {
    return Effect.succeed<DraftOutcome>({
      _tag: "Refused",
      reason: noSummaryRefusal,
    });
  }
  if (tool.offeredActionTools !== undefined) {
    return draftChoiceProposal(drafting, tool.offeredActionTools, call);
  }
  return tool
    .codeOfferOf(
      call.input,
      shownAccessOf({ ...drafting, tool, input: call.input })
    )
    .pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => draftCallApproval(drafting, tool, call),
          onSome: (offer) => draftCodeOffer(drafting, { tool, call }, offer),
        })
      ),
      Effect.catchTag("ToolFailed", ({ message }) =>
        Effect.succeed<DraftOutcome>({ _tag: "Refused", reason: message })
      )
    );
};
