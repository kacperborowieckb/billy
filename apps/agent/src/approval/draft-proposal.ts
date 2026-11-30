import { Effect, Option, Schema } from "effect";

import { shownLineTextOf } from "../mcp/mcp-line-text.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
import { Redactor } from "../tracing/redactor.ts";
import { fitsOneApprovalRow } from "./approval-summary.ts";
import {
  CallRefused,
  checkedCallOf,
  expiryInstantAfter,
  holdsOperatorSecret,
} from "./draft-approval.ts";
import type { ApprovalDrafting, DraftOutcome } from "./draft-approval.ts";
import { PendingApprovals } from "./pending-approvals.ts";
import { ProposalRequestSchema } from "./proposal-request.ts";
import type { ProposalRequest } from "./proposal-request.ts";
import { maxChoiceNameCharacters, shownProposalLinesOf } from "./proposal.ts";
import type { ProposalChoice } from "./proposal.ts";

const notMade = (reason: string) =>
  `No Proposal was made, and nothing waits for the Owner. ${reason}`;

export const untrustedProposalRefusal = notMade(
  "This Turn read text from outside, and code cannot check an offer from such a Turn yet. Do not try again. Tell the Owner in your message what you would change."
);

export const proposalShapeRefusal = notMade(
  "Give exactly one Choice with exactly one action."
);

export const choiceNameRefusal = notMade(
  `The name of a button must have 1 to ${maxChoiceNameCharacters} characters. Call make_proposal again with such a name.`
);

export const secretChoiceNameRefusal = notMade(
  "The name of a button holds a secret of the Operator. Tell the Owner that you could not offer it."
);

export const notAnActionRefusal = notMade(
  "That tool cannot be an action. Use only a tool that make_proposal lists, or tell the Owner in your message what you would change."
);

export const actionInputRefusal = notMade(
  "The input of the action does not match the input of its tool. Check it and call make_proposal again."
);

export const unchangingActionRefusal = notMade(
  "An action must be a change that the Owner can allow with a tap."
);

export const proposalTooLongRefusal = notMade(
  "It is too long to show to the Owner. Offer a smaller change."
);

const refusedWith = (reason: string) => new CallRefused({ reason });

const checkedNameOf = Effect.fnUntraced(function* checkedNameOf(
  requestedName: string
) {
  const redactor = yield* Redactor;
  const name = shownLineTextOf(requestedName);
  if (holdsOperatorSecret(redactor, [requestedName, name])) {
    return yield* refusedWith(secretChoiceNameRefusal);
  }
  if (name === "" || [...name].length > maxChoiceNameCharacters) {
    return yield* refusedWith(choiceNameRefusal);
  }
  return name;
});

type RequestedAction = ProposalRequest["choices"][number]["actions"][number];

interface ActionCheck {
  readonly drafting: ApprovalDrafting;
  readonly actionTools: AgentTools;
}

const checkedActionOf = Effect.fnUntraced(function* checkedActionOf(
  { drafting, actionTools }: ActionCheck,
  { tool: toolName, input: requestedInput }: RequestedAction
) {
  const tool = toolNamed(actionTools, toolName);
  if (tool === undefined || tool.offeredActionTools !== undefined) {
    return yield* refusedWith(notAnActionRefusal);
  }
  const input = yield* tool
    .decodedInputOf(requestedInput)
    .pipe(Effect.mapError(() => refusedWith(actionInputRefusal)));
  const riskClass = tool.riskClassOf(input);
  if (riskClass === "read" || riskClass === "blocked") {
    return yield* refusedWith(unchangingActionRefusal);
  }
  const { summary, ownerSummary, expectedFingerprint } = yield* checkedCallOf({
    tool,
    input,
    trustLevel: drafting.trustLevel,
    sourceConnections: drafting.sourceConnections,
  }).pipe(Effect.mapError(({ reason }) => refusedWith(notMade(reason))));
  return {
    action: {
      toolName,
      frozenInput: input,
      summary,
      ...(ownerSummary === undefined ? {} : { ownerSummary }),
      ...(expectedFingerprint === undefined ? {} : { expectedFingerprint }),
      quick:
        tool.isUndoable(input) &&
        tool.hasExternalEffect !== true &&
        tool.outsideDestinationsOf(input).length === 0,
    },
    expiryMillis: tool.approvalExpiryMillis ?? drafting.expiryMillis,
  };
});

const onlyOneOf = <Item>(items: readonly Item[]) => {
  const [first] = items;
  return items.length === 1 ? Option.fromNullishOr(first) : Option.none();
};

const checkedProposalOf = Effect.fnUntraced(function* checkedProposalOf(
  check: ActionCheck,
  input: unknown
) {
  const request = Schema.decodeUnknownOption(ProposalRequestSchema)(input);
  const choice = request.pipe(
    Option.flatMap(({ choices }) => onlyOneOf(choices))
  );
  const action = choice.pipe(
    Option.flatMap(({ actions }) => onlyOneOf(actions))
  );
  if (Option.isNone(choice) || Option.isNone(action)) {
    return yield* refusedWith(proposalShapeRefusal);
  }
  const name = yield* checkedNameOf(choice.value.name);
  const checked = yield* checkedActionOf(check, action.value);
  const choices: readonly ProposalChoice[] = [
    { name, actions: [checked.action] },
  ];
  if (!fitsOneApprovalRow(shownProposalLinesOf({ choices }))) {
    return yield* refusedWith(proposalTooLongRefusal);
  }
  return {
    proposal: { choices },
    expiryMillis: Math.min(check.drafting.expiryMillis, checked.expiryMillis),
  };
});

export const draftChoiceProposal = Effect.fnUntraced(
  function* draftChoiceProposal(
    drafting: ApprovalDrafting,
    actionTools: AgentTools,
    call: ApprovalRequestedCall
  ) {
    const pendingApprovals = yield* PendingApprovals;
    const { turnEventId, trustLevel, origin } = drafting;
    if (trustLevel === "untrusted") {
      return yield* refusedWith(untrustedProposalRefusal);
    }
    const { proposal, expiryMillis } = yield* checkedProposalOf(
      { drafting, actionTools },
      call.input
    );
    const draft = yield* pendingApprovals.draftProposal({
      proposal,
      turnEventId,
      toolCallId: call.callId,
      trustLevel,
      origin,
      expiresAt: yield* expiryInstantAfter(expiryMillis),
    });
    return { _tag: "Drafted", draft } satisfies DraftOutcome;
  },
  Effect.catchTag("CallRefused", ({ reason }) =>
    Effect.succeed<DraftOutcome>({ _tag: "Refused", reason })
  )
);
