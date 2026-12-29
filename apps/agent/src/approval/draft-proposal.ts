import { Effect, Schema } from "effect";

import { shownLineTextOf } from "../mcp/mcp-line-text.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTool, AgentTools } from "../model-gateway/agent-tool.ts";
import type { ApprovalRequestedCall } from "../model-gateway/model-step.ts";
import { toolOfInput } from "../model-gateway/tool-of-call.ts";
import { Redactor } from "../tracing/redactor.ts";
import { inputFormOf } from "./action-form.ts";
import { fitsOneApprovalRow } from "./approval-summary.ts";
import { changesNothing } from "./call-class.ts";
import {
  DifferentChoiceNamesSchema,
  OneAlphabetPerWordNameSchema,
  SizedChoiceNameSchema,
  UnlikeCodeButtonNameSchema,
} from "./choice-name-schemas.ts";
import { orderedByConnection } from "./connection-lines.ts";
import {
  CallRefused,
  checkedCallOf,
  expiryInstantAfter,
  holdsOperatorSecret,
} from "./draft-approval.ts";
import type { ApprovalDrafting, DraftOutcome } from "./draft-approval.ts";
import { PendingApprovals } from "./pending-approvals.ts";
import {
  ChoicesWithAnActionSchema,
  ChoicesWithOneNoAnswerAtMostSchema,
  SizedProposalRequestSchema,
} from "./proposal-request.ts";
import type { RequestedAction, RequestedChoice } from "./proposal-request.ts";
import {
  maxActionsPerChoice,
  maxChoiceNameCharacters,
  maxChoicesPerProposal,
  shownProposalLinesOf,
} from "./proposal.ts";
import { removedChoiceNoticeOf } from "./removed-choice-notice.ts";
import { holdsTextOutsideOwnerWords } from "./standing-instruction.ts";
import { outsideStandingInstructionReason } from "./tool-gate.ts";
import { unknownFieldsOf } from "./unknown-fields.ts";

const notMade = (reason: string) =>
  `No Proposal was made, and nothing waits for the Owner. ${reason}`;

export const proposalShapeRefusal = notMade(
  `Give 1 to ${maxChoicesPerProposal} Choices, each with at most ${maxActionsPerChoice} actions.`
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

export const mixedAlphabetNameRefusal = notMade(
  "A word in the name of a button mixes two alphabets. Write each word in one alphabet and call make_proposal again."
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

const actionInputRefusal = ({
  toolName,
  issue,
  form,
}: {
  readonly toolName: string;
  readonly issue: string;
  readonly form: string;
}) =>
  notMade(
    `The input of the ${toolName} action is wrong. ${issue}\nIts form is: ${form}\nCorrect the input and call make_proposal again.`
  );

const maxInputIssueCharacters = 500;

export const unchangingActionRefusal = notMade(
  "An action must be a change that the Owner can allow with a tap."
);

export const proposalTooLongRefusal = notMade(
  "It is too long to show to the Owner. Offer a smaller change."
);

const refusedWith = (reason: string) => new CallRefused({ reason });

const decodedOrRefused = <Decoded>(
  schema: Schema.Decoder<Decoded>,
  input: unknown,
  refusal: string
) =>
  Schema.decodeUnknownEffect(schema)(input).pipe(
    Effect.mapError(() => refusedWith(refusal))
  );

const checkedNameOf = Effect.fnUntraced(function* checkedNameOf(
  requestedName: string
) {
  const redactor = yield* Redactor;
  const name = shownLineTextOf(requestedName);
  if (holdsOperatorSecret(redactor, [requestedName, name])) {
    return yield* refusedWith(secretChoiceNameRefusal);
  }
  yield* decodedOrRefused(SizedChoiceNameSchema, name, choiceNameRefusal);
  yield* decodedOrRefused(
    UnlikeCodeButtonNameSchema,
    name,
    codeButtonNameRefusal
  );
  return yield* decodedOrRefused(
    OneAlphabetPerWordNameSchema,
    name,
    mixedAlphabetNameRefusal
  );
});

interface ActionCheck {
  readonly drafting: ApprovalDrafting;
  readonly actionTools: AgentTools;
}

interface RequestedToolInput {
  readonly tool: AgentTool;
  readonly toolName: string;
  readonly requestedInput: unknown;
}

const refusedInput = Effect.fnUntraced(function* refusedInput(
  { tool, toolName, requestedInput }: RequestedToolInput,
  issue: string
) {
  const redactor = yield* Redactor;
  const form = yield* Effect.promise(() =>
    inputFormOf(toolOfInput(tool, requestedInput))
  );
  return yield* refusedWith(
    actionInputRefusal({
      toolName,
      issue: redactor.redact(issue).slice(0, maxInputIssueCharacters),
      form,
    })
  );
});

const decodedActionInputOf = Effect.fnUntraced(function* decodedActionInputOf(
  request: RequestedToolInput
) {
  const { tool, requestedInput } = request;
  const decoded = yield* tool
    .decodedInputOf(requestedInput)
    .pipe(
      Effect.catchTag("ToolFailed", ({ message }) =>
        refusedInput(request, message)
      )
    );
  const unknownFields = unknownFieldsOf(requestedInput, decoded);
  if (unknownFields.length > 0) {
    return yield* refusedInput(
      request,
      `Its form has no field named ${unknownFields.join(", ")}.`
    );
  }
  return decoded;
});

const checkedActionOf = Effect.fnUntraced(function* checkedActionOf(
  { drafting, actionTools }: ActionCheck,
  { tool: toolName, input: requestedInput }: RequestedAction
) {
  const named = toolNamed(actionTools, toolName);
  if (named === undefined || named.offeredActionTools !== undefined) {
    return yield* refusedWith(notAnActionRefusal);
  }
  const decodedInput = yield* decodedActionInputOf({
    tool: named,
    toolName,
    requestedInput,
  });
  const tool = toolOfInput(named, decodedInput);
  const input = yield* tool
    .actionInputOf(decodedInput)
    .pipe(Effect.mapError(({ message }) => refusedWith(notMade(message))));
  const callClass = tool.callClassOf(input);
  if (changesNothing(tool, input) || callClass === "Blocked") {
    return yield* refusedWith(unchangingActionRefusal);
  }
  const {
    summary,
    shortLine,
    ownerSummary,
    expectedFingerprint,
    targetFingerprint,
  } = yield* checkedCallOf({
    tool,
    summaryOf: tool.actionSummaryOf,
    input,
    trustLevel: drafting.trustLevel,
    sourceConnections: drafting.sourceConnections,
    ownAccountsRead: drafting.ownAccountsRead,
    isFoundUrl: drafting.isFoundUrl,
  }).pipe(Effect.mapError(({ reason }) => refusedWith(notMade(reason))));
  return {
    storesOutsideInstruction: holdsTextOutsideOwnerWords(
      tool.storesStandingInstruction(input),
      drafting.ownerWords
    ),
    action: {
      toolName,
      frozenInput: input,
      summary,
      ...(shortLine === undefined ? {} : { shortLine }),
      ...(ownerSummary === undefined ? {} : { ownerSummary }),
      ...(expectedFingerprint === undefined ? {} : { expectedFingerprint }),
      ...(targetFingerprint === undefined ? {} : { targetFingerprint }),
      callClass,
      quick:
        tool.isUndoable(input) &&
        tool.hasExternalEffect !== true &&
        tool.outsideDestinationsOf(input).length === 0,
    },
    expiryMillis: tool.approvalExpiryMillis ?? drafting.expiryMillis,
  };
});

const requestedChoicesOf = Effect.fnUntraced(function* requestedChoicesOf(
  input: unknown
) {
  const { choices } = yield* decodedOrRefused(
    SizedProposalRequestSchema,
    input,
    proposalShapeRefusal
  );
  yield* decodedOrRefused(
    ChoicesWithAnActionSchema,
    choices,
    noActionChoiceOnlyRefusal
  );
  return yield* decodedOrRefused(
    ChoicesWithOneNoAnswerAtMostSchema,
    choices,
    secondNoActionChoiceRefusal
  );
});

const checkedChoiceOf = Effect.fnUntraced(function* checkedChoiceOf(
  check: ActionCheck,
  { name: requestedName, actions }: RequestedChoice
) {
  const name = yield* checkedNameOf(requestedName);
  const checked = yield* Effect.forEach(
    actions,
    (action) => checkedActionOf(check, action),
    { concurrency: 1 }
  );
  return {
    choice: {
      name,
      actions: orderedByConnection(checked.map(({ action }) => action)),
    },
    expiriesMillis: checked.map(({ expiryMillis }) => expiryMillis),
    storesOutsideInstruction: checked.some(
      ({ storesOutsideInstruction }) => storesOutsideInstruction
    ),
  };
});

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
  yield* decodedOrRefused(
    DifferentChoiceNamesSchema,
    choices.map(({ name }) => name),
    doubleChoiceNameRefusal
  );
  if (!fitsOneApprovalRow(shownProposalLinesOf({ choices }))) {
    return yield* refusedWith(proposalTooLongRefusal);
  }
  return checked;
});

type CheckedChoice = Effect.Success<ReturnType<typeof checkedChoiceOf>>;

const hasAction = ({ choice }: CheckedChoice) => choice.actions.length > 0;

const offeredChoicesOf = Effect.fnUntraced(function* offeredChoicesOf(
  { trustLevel }: ApprovalDrafting,
  checked: readonly CheckedChoice[]
) {
  if (trustLevel === "owner") {
    return { choices: checked, removedNotices: [] };
  }
  const choices = checked.filter(
    ({ storesOutsideInstruction }) => !storesOutsideInstruction
  );
  const removedNotices = checked
    .filter(({ storesOutsideInstruction }) => storesOutsideInstruction)
    .map(({ choice }) =>
      removedChoiceNoticeOf(choice.name, outsideStandingInstructionReason)
    );
  if (!choices.some(hasAction)) {
    return yield* refusedWith(notMade(removedNotices.join(" ")));
  }
  return { choices, removedNotices };
});

export const draftChoiceProposal = Effect.fnUntraced(
  function* draftChoiceProposal(
    drafting: ApprovalDrafting,
    actionTools: AgentTools,
    call: ApprovalRequestedCall
  ) {
    const pendingApprovals = yield* PendingApprovals;
    const { turnEventId, trustLevel, origin } = drafting;
    const checked = yield* checkedProposalOf(
      { drafting, actionTools },
      call.input
    );
    const { choices, removedNotices } = yield* offeredChoicesOf(
      drafting,
      checked
    );
    const expiryMillis = Math.min(
      drafting.expiryMillis,
      ...choices.flatMap(({ expiriesMillis }) => expiriesMillis)
    );
    const draft = yield* pendingApprovals.draftProposal({
      proposal: { choices: choices.map(({ choice }) => choice) },
      turnEventId,
      toolCallId: call.callId,
      trustLevel,
      origin,
      expiresAt: yield* expiryInstantAfter(expiryMillis),
    });
    return {
      _tag: "Drafted",
      draft,
      ...(removedNotices.length === 0
        ? {}
        : { notice: removedNotices.join(" ") }),
    } satisfies DraftOutcome;
  },
  Effect.catchTag("CallRefused", ({ reason }) =>
    Effect.succeed<DraftOutcome>({ _tag: "Refused", reason })
  )
);
