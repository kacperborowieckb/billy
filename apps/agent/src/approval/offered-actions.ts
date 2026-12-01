import { and, eq, like } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { decodePendingApproval, isChoiceProposal } from "./pending-approval.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";
import { toolNamesOfOffer } from "./proposal.ts";

export const proposalWithActionExists = (
  database: AgentStorage["Service"]["database"],
  toolName: string
) =>
  database
    .select()
    .from(pendingApprovals)
    .where(
      and(
        eq(pendingApprovals.kind, "choice_proposal"),
        like(pendingApprovals.proposal, `%${toolName}%`)
      )
    )
    .pipe(
      Effect.map((rows) =>
        rows
          .map((row) => decodePendingApproval(row))
          .some(
            (row) =>
              isChoiceProposal(row) &&
              toolNamesOfOffer(row.proposal).includes(toolName)
          )
      )
    );
