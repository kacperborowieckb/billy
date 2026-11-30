import { Effect, Option, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { PendingApprovals } from "./pending-approvals.ts";
import { withdrawProposalToolName } from "./proposal-tool-names.ts";
import type { WithdrawalRefusal } from "./proposal-withdrawal.ts";

const notWithdrawn = (reason: string) => `Nothing was withdrawn. ${reason}`;

export const withdrawalRefusalMessages: Readonly<
  Record<WithdrawalRefusal, string>
> = {
  not_an_open_proposal: notWithdrawn(
    "No open Proposal of yours has this id. You can withdraw only your own Proposal. An Approval and a question of a service wait for the Owner's buttons."
  ),
  answered: notWithdrawn(
    "The Owner already answered this Proposal with a button, so what that button does is not undone. Tell the Owner."
  ),
  expired: notWithdrawn(
    "This Proposal already expired, so its buttons run nothing."
  ),
  withdrawn: notWithdrawn("This Proposal is already withdrawn."),
};

export const withdrawalFailedMessage = notWithdrawn(
  "The Proposal is still open. Tell the Owner that you could not withdraw it."
);

const WithdrawProposalInput = Schema.Struct({
  pendingApprovalId: Schema.String.pipe(
    Schema.annotate({
      description:
        "The id of your open Proposal, from the list of what waits for the Owner or from the result of make_proposal.",
    })
  ),
});

export interface WithdrawProposalServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly withdrawProposal: PendingApprovals["Service"]["withdraw"];
}

export const withdrawProposalTool = (
  { withdrawProposal, progress, redactor }: WithdrawProposalServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: withdrawProposalToolName,
      riskClass: "read",
      description:
        "Withdraw one open Proposal of yours. Its buttons close and its message shows that it was withdrawn, so a later tap runs nothing. Use it after you did what the Owner asked in words in place of a tap, or when the offer no longer fits. It runs nothing and changes no data of the Owner. It cannot withdraw an Approval or a question of a service.",
      inputSchema: WithdrawProposalInput,
      failureMessage: withdrawalFailedMessage,
      work: Effect.fnUntraced(function* withdrawEffect({ pendingApprovalId }) {
        const refusal = yield* withdrawProposal({
          eventId,
          pendingApprovalId,
        });
        if (Option.isSome(refusal)) {
          return yield* new ToolFailed({
            message: withdrawalRefusalMessages[refusal.value],
          });
        }
        return { pendingApprovalId, withdrawn: true };
      }),
    }
  );
