import { Effect } from "effect";

import type { AgentTool } from "../model-gateway/agent-tool.ts";
import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
import { Redactor } from "../tracing/redactor.ts";
import type { CodeOffer, CodeOfferChoice, OfferedCall } from "./code-offer.ts";
import {
  CallRefused,
  expiryInstantAfter,
  holdsOperatorSecret,
  operatorSecretRefusal,
} from "./draft-approval.ts";
import type { ApprovalDrafting, DraftOutcome } from "./draft-approval.ts";
import { PendingApprovals } from "./pending-approvals.ts";
import type { ProposalChoice, ProposedAction } from "./proposal.ts";

const offeredActionOf = (
  tool: AgentTool,
  toolName: string,
  { input, summary, contentFingerprint }: OfferedCall
): ProposedAction => {
  const expectedFingerprint = tool.expectedFingerprintOf(input);
  return {
    toolName,
    frozenInput: input,
    summary,
    ...(expectedFingerprint === undefined ? {} : { expectedFingerprint }),
    ...(contentFingerprint === undefined ? {} : { contentFingerprint }),
    callClass: tool.callClassOf(input),
    quick: false,
  };
};

const proposalChoiceOf = (
  tool: AgentTool,
  toolName: string,
  choice: CodeOfferChoice | ProposalChoice
): ProposalChoice => {
  if ("actions" in choice) {
    return choice;
  }
  const { name, calls, replies } = choice;
  return {
    name,
    actions: calls.map((offered) => offeredActionOf(tool, toolName, offered)),
    ...(replies === undefined ? {} : { replies }),
  };
};

export const draftCodeOffer = Effect.fnUntraced(
  function* draftCodeOffer(
    { turnEventId, trustLevel, origin, expiryMillis }: ApprovalDrafting,
    { tool, call }: { tool: AgentTool; call: ApprovalRequestedCall },
    { cardText, choices, expiresAt }: CodeOffer
  ) {
    const redactor = yield* Redactor;
    const proposal = {
      cardText,
      choices: choices.map((choice) =>
        proposalChoiceOf(tool, call.name, choice)
      ),
    };
    if (holdsOperatorSecret(redactor, proposal)) {
      return yield* new CallRefused({ reason: operatorSecretRefusal });
    }
    const pendingApprovals = yield* PendingApprovals;
    const draft = yield* pendingApprovals.draftProposal({
      proposal,
      turnEventId,
      toolCallId: call.callId,
      trustLevel,
      origin,
      expiresAt:
        expiresAt ??
        (yield* expiryInstantAfter(tool.approvalExpiryMillis ?? expiryMillis)),
    });
    return { _tag: "Drafted", draft } satisfies DraftOutcome;
  },
  Effect.catchTag("CallRefused", ({ reason }) =>
    Effect.succeed<DraftOutcome>({ _tag: "Refused", reason })
  )
);
