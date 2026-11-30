import { Schema } from "effect";

import { quoted, shownSummaryOf } from "./approval-summary.ts";
import {
  isPendingApprovalId,
  pendingApprovalIdLength,
} from "./pending-approval-id.ts";

export const makeProposalToolName = "make_proposal";

export const maxChoicesPerProposal = 5;

export const maxActionsPerChoice = 1;

export const maxChoiceNameCharacters = 32;

export const ProposedActionSchema = Schema.Struct({
  toolName: Schema.String,
  frozenInput: Schema.Unknown,
  summary: Schema.String,
  ownerSummary: Schema.optionalKey(Schema.String),
  expectedFingerprint: Schema.optionalKey(Schema.String),
  quick: Schema.Boolean,
});

export type ProposedAction = typeof ProposedActionSchema.Type;

export const ProposalChoiceSchema = Schema.Struct({
  name: Schema.String,
  actions: Schema.Array(ProposedActionSchema),
});

export type ProposalChoice = typeof ProposalChoiceSchema.Type;

export const ProposalOfferSchema = Schema.Struct({
  choices: Schema.Array(ProposalChoiceSchema),
});

export type ProposalOffer = typeof ProposalOfferSchema.Type;

export const encodeProposalOffer = Schema.encodeSync(
  Schema.fromJsonString(ProposalOfferSchema)
);

export const actionsOfOffer = ({ choices }: ProposalOffer) =>
  choices.flatMap(({ actions }) => actions);

export const toolNamesOfOffer = (offer: ProposalOffer) =>
  actionsOfOffer(offer).map(({ toolName }) => toolName);

export const isQuickOffer = (offer: ProposalOffer) =>
  actionsOfOffer(offer).every(({ quick }) => quick);

const noActionLine = "Nothing runs";

const shownActionLinesOf = (actions: readonly ProposedAction[]) =>
  actions.length === 0
    ? [noActionLine]
    : actions.map((action) => shownSummaryOf(action).summary);

export const shownProposalLinesOf = ({ choices }: ProposalOffer) =>
  choices
    .flatMap(({ name, actions }) => [
      `${name}:`,
      ...shownActionLinesOf(actions).map((line) => `- ${line}`),
    ])
    .join("\n");

export const proposalSummaryOf = ({ choices }: ProposalOffer) =>
  choices
    .map(({ name, actions }) => {
      const summaries =
        actions.length === 0
          ? ["no action"]
          : actions.map(({ summary }) => summary);
      return `${quoted(name)} (${summaries.join("; ")})`;
    })
    .join(", ");

const callIdSeparator = ".";

export const actionCallIdOf = (
  pendingApprovalId: string,
  actionIndex: number
) => `${pendingApprovalId}${callIdSeparator}${actionIndex}`;

export const pendingApprovalIdOfCallId = (callId: string) => {
  const id = callId.slice(0, pendingApprovalIdLength);
  return isPendingApprovalId(id) &&
    callId.charAt(pendingApprovalIdLength) === callIdSeparator
    ? id
    : callId;
};
