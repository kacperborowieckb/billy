import { Effect } from "effect";

import type { SideSessionRunOrigin } from "../approval/approval-origin.ts";
import {
  approvalUnavailableRefusal,
  draftApproval,
  proposalLimitRefusal,
} from "../approval/draft-approval.ts";
import type { DraftOutcome } from "../approval/draft-approval.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
import type { TrustLevel } from "../notes/note.ts";
import { approvalResultOf } from "./step-closing.ts";
import type { ClosingResult } from "./step-closing.ts";

export type ApprovalAsking =
  | { readonly _tag: "AskOwner"; readonly expiryMillis: number }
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
  readonly tools: AgentTools;
  readonly earlierDraftCount: number;
}

const refused = (reason: string) =>
  Effect.succeed<DraftOutcome>({ _tag: "Refused", reason });

const draftOrRefusal = (
  { asking, earlierDraftCount, ...turn }: ApprovalStep,
  call: ApprovalRequestedCall
) => {
  if (asking._tag === "Unavailable") {
    return refused(approvalUnavailableRefusal);
  }
  if (asking._tag === "AskOwner") {
    return draftApproval({ ...turn, expiryMillis: asking.expiryMillis }, call);
  }
  return earlierDraftCount < asking.maxProposals
    ? draftApproval(
        { ...turn, expiryMillis: asking.expiryMillis, origin: asking.origin },
        call
      )
    : refused(proposalLimitRefusal(asking.maxProposals));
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
        {
          ...step,
          earlierDraftCount: step.earlierDraftCount + drafts.length,
        },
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
