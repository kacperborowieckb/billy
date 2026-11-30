import { Effect, Option, Schema } from "effect";

import { shownLineTextOf } from "../mcp/mcp-line-text.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
import { Redactor } from "../tracing/redactor.ts";
import { fitsOneApprovalRow } from "./approval-summary.ts";
import { looksLikeCodeButton } from "./code-button-labels.ts";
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
import {
  maxActionsPerChoice,
  maxChoiceNameCharacters,
  maxChoicesPerProposal,
  shownProposalLinesOf,
} from "./proposal.ts";
import type { ProposalChoice } from "./proposal.ts";

const notMade = (reason: string) =>
  `No Proposal was made, and nothing waits for the Owner. ${reason}`;

export const untrustedProposalRefusal = notMade(
  "This Turn read text from outside, and code cannot check an offer from such a Turn yet. Do not try again. Tell the Owner in your message what you would change."
);

export const proposalShapeRefusal = notMade(
  `Give 1 to ${maxChoicesPerProposal} Choices, each with at most ${maxActionsPerChoice} action.`
);

export const noActionChoiceOnlyRefusal = notMade(
  "A Proposal needs a Choice with an action. When you have no change to offer, make no Proposal and write in your message."
);

export const secondNoActionChoiceRefusal = notMade(
  "Only one Choice can have no action. Keep one such Choice and call make_proposal again."
);

export const doubleChoiceNameRefusal = notMade(
  "Two buttons have the same name. Give each button its own name and call make_proposal again."
);

export const codeButtonNameRefusal = notMade(
  "The name of a button looks like a button that code adds. Use a name that says what a tap does, and call make_proposal again."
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
  if (looksLikeCodeButton(name)) {
    return yield* refusedWith(codeButtonNameRefusal);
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

type RequestedChoices = ProposalRequest["choices"];

const shapeRefusalOf = (choices: RequestedChoices) => {
  if (
    choices.length === 0 ||
    choices.length > maxChoicesPerProposal ||
    choices.some(({ actions }) => actions.length > maxActionsPerChoice)
  ) {
    return proposalShapeRefusal;
  }
  const choicesWithoutAction = choices.filter(
    ({ actions }) => actions.length === 0
  ).length;
  if (choicesWithoutAction === choices.length) {
    return noActionChoiceOnlyRefusal;
  }
  return choicesWithoutAction > 1 ? secondNoActionChoiceRefusal : undefined;
};

const requestedChoicesOf = Effect.fnUntraced(function* requestedChoicesOf(
  input: unknown
) {
  const request = Schema.decodeUnknownOption(ProposalRequestSchema)(input);
  if (Option.isNone(request)) {
    return yield* refusedWith(proposalShapeRefusal);
  }
  const { choices } = request.value;
  const refusal = shapeRefusalOf(choices);
  if (refusal !== undefined) {
    return yield* refusedWith(refusal);
  }
  return choices;
});

const checkedChoiceOf = Effect.fnUntraced(function* checkedChoiceOf(
  check: ActionCheck,
  { name: requestedName, actions }: RequestedChoices[number]
) {
  const name = yield* checkedNameOf(requestedName);
  const checked = yield* Effect.forEach(
    actions,
    (action) => checkedActionOf(check, action),
    { concurrency: 1 }
  );
  return {
    choice: { name, actions: checked.map(({ action }) => action) },
    expiriesMillis: checked.map(({ expiryMillis }) => expiryMillis),
  };
});

const comparedNameOf = (name: string) => name.normalize("NFKC").toLowerCase();

const namesDiffer = (choices: readonly ProposalChoice[]) =>
  new Set(choices.map(({ name }) => comparedNameOf(name))).size ===
  choices.length;

const checkedProposalOf = Effect.fnUntraced(function* checkedProposalOf(
  check: ActionCheck,
  input: unknown
) {
  const requested = yield* requestedChoicesOf(input);
  const checked = yield* Effect.forEach(
    requested,
    (choice) => checkedChoiceOf(check, choice),
    { concurrency: 1 }
  );
  const choices = checked.map(({ choice }) => choice);
  if (!namesDiffer(choices)) {
    return yield* refusedWith(doubleChoiceNameRefusal);
  }
  if (!fitsOneApprovalRow(shownProposalLinesOf({ choices }))) {
    return yield* refusedWith(proposalTooLongRefusal);
  }
  return {
    proposal: { choices },
    expiryMillis: Math.min(
      check.drafting.expiryMillis,
      ...checked.flatMap(({ expiriesMillis }) => expiriesMillis)
    ),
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
