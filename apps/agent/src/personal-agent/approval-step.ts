import { Effect, Option } from "effect";

import type {
  BackgroundJobRunOrigin,
  SideSessionRunOrigin,
} from "../approval/approval-origin.ts";
import {
  approvalUnavailableRefusal,
  proposalLimitRefusal,
} from "../approval/draft-approval.ts";
import type { DraftOutcome } from "../approval/draft-approval.ts";
import { draftApproval } from "../approval/draft-pending-approval.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
import type { TrustLevel } from "../notes/note.ts";

export type ApprovalAsking =
  | {
      readonly _tag: "AskOwner";
      readonly expiryMillis: number;
      readonly maxProposals: number;
      readonly origin?: BackgroundJobRunOrigin;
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
  readonly ownAccountsRead: readonly string[];
  readonly isFoundUrl: (url: string) => boolean;
  readonly ownerWords: string | undefined;
  readonly tools: AgentTools;
  readonly earlierDrafts: readonly DraftApproval[];
}

const refused = (reason: string) =>
  Effect.succeed<DraftOutcome>({ _tag: "Refused", reason });

const offersChoices = (tools: AgentTools, { name }: ApprovalRequestedCall) =>
  toolNamed(tools, name)?.offeredActionTools !== undefined;

const choiceProposalCountOf = (drafts: readonly DraftApproval[]) =>
  drafts.filter(
    ({ proposal }) => proposal !== undefined && proposal.cardText === undefined
  ).length;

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
      : draftApproval(
          {
            ...turn,
            expiryMillis: asking.expiryMillis,
            ...(asking.origin === undefined ? {} : { origin: asking.origin }),
          },
          call
        );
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

export interface TurnAsking {
  readonly asking: ApprovalAsking;
  readonly turnEventId: string;
  readonly trust: TurnTrust;
  readonly tools: AgentTools;
  readonly drafts: DraftApproval[];
}

export const ownerAskingOf =
  ({ asking, turnEventId, trust, tools, drafts }: TurnAsking) =>
  (call: ApprovalRequestedCall) =>
    draftOrRefusal(
      {
        asking,
        turnEventId,
        trustLevel: trust.current(),
        sourceConnections: trust.sourceConnections(),
        ownAccountsRead: trust.ownAccountsRead(),
        isFoundUrl: trust.isFoundUrl,
        ownerWords: Option.getOrUndefined(trust.ownerWords()),
        tools,
        earlierDrafts: [...drafts],
      },
      call
    ).pipe(
      Effect.tap((drafted) =>
        Effect.sync(() => {
          if (drafted._tag === "Drafted") {
            drafts.push(drafted.draft);
          }
        })
      )
    );
