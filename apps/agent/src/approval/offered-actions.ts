import { and, eq, like } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { decodePendingApproval, isChoiceProposal } from "./pending-approval.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";
import { actionsOfOffer } from "./proposal.ts";
import type { ProposedAction } from "./proposal.ts";

export interface OfferedAction {
  readonly storedText: string;
  readonly isOffered: (action: ProposedAction) => boolean;
}

export const proposalWithActionExists = (
  database: AgentStorage["Service"]["database"],
  { storedText, isOffered }: OfferedAction
) =>
  database
    .select()
    .from(pendingApprovals)
    .where(
      and(
        eq(pendingApprovals.kind, "choice_proposal"),
        like(pendingApprovals.proposal, `%${storedText}%`)
      )
    )
    .pipe(
      Effect.map((rows) =>
        rows
          .map((row) => decodePendingApproval(row))
          .some(
            (row) =>
              isChoiceProposal(row) &&
              actionsOfOffer(row.proposal).some(isOffered)
          )
      )
    );
