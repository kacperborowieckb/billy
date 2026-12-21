import { Effect, Option } from "effect";

import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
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
  const tool = toolNamed(drafting.tools, call.name);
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
