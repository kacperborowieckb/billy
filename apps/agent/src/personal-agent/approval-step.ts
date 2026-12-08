import { Effect } from "effect";

import type { SideSessionRunOrigin } from "../approval/approval-origin.ts";
import {
  approvalUnavailableRefusal,
  proposalLimitRefusal,
} from "../approval/draft-approval.ts";
import type { DraftOutcome } from "../approval/draft-approval.ts";
import { draftApproval } from "../approval/draft-pending-approval.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
import type { TrustLevel } from "../notes/note.ts";
import { approvalResultOf } from "./step-closing.ts";
import type { ClosingResult } from "./step-closing.ts";

export type ApprovalAsking =
  | {
      readonly _tag: "AskOwner";
      readonly expiryMillis: number;
      readonly maxProposals: number;
    }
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
  readonly ownerWords: string | undefined;
  readonly tools: AgentTools;
  readonly earlierDrafts: readonly DraftApproval[];
}

const refused = (reason: string) =>
  Effect.succeed<DraftOutcome>({ _tag: "Refused", reason });

const offersChoices = (tools: AgentTools, { name }: ApprovalRequestedCall) =>
  toolNamed(tools, name)?.offeredActionTools !== undefined;

const choiceProposalCountOf = (drafts: readonly DraftApproval[]) =>
  drafts.filter(({ proposal }) => proposal !== undefined).length;

const draftOrRefusal = (
  { asking, earlierDrafts, ...turn }: ApprovalStep,
  call: ApprovalRequestedCall
) => {
  if (asking._tag === "Unavailable") {
    return refused(approvalUnavailableRefusal);
  }
  if (asking._tag === "AskOwner") {
    return offersChoices(turn.tools, call) &&
      choiceProposalCountOf(earlierDrafts) >= asking.maxProposals
      ? refused(proposalLimitRefusal(asking.maxProposals))
      : draftApproval({ ...turn, expiryMillis: asking.expiryMillis }, call);
  }
  if (earlierDrafts.length >= asking.maxProposals) {
    return refused(proposalLimitRefusal(asking.maxProposals));
  }
  const drafting = {
    ...turn,
    expiryMillis: asking.expiryMillis,
    origin: asking.origin,
  };
  return draftApproval(drafting, call);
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
        { ...step, earlierDrafts: [...step.earlierDrafts, ...drafts] },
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
