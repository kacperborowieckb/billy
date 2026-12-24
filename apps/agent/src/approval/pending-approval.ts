import { Schema } from "effect";

import { ChannelNameSchema, channelNames } from "../channels/channel-name.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import {
  ServerAnswerSchema,
  ServerQuestionSchema,
} from "../mcp/mcp-server-question.ts";
import {
  callApprovalKinds,
  pendingApprovalStates,
  trustLevels,
} from "../personal-agent/storage-values.ts";
import { withCurrentCall } from "../settings/earlier-setting-calls.ts";
import { storedCallNameOf } from "../settings/settings-names.ts";
import {
  ApprovalOriginSchema,
  sideSessionRunThatDrafted,
} from "./approval-origin.ts";
import { AnswerLabelsSchema } from "./approval-summary.ts";
import { callClasses } from "./call-class.ts";
import { selectsLine } from "./line-selection.ts";
import {
  actionCallIdOf,
  batchSummaryOf,
  callNamesOfOffer,
  proposalSummaryOf,
  ProposalChoiceSchema,
  ProposalOfferSchema,
  toolNamesOfOffer,
} from "./proposal.ts";
import type { ProposalOffer } from "./proposal.ts";

export const CopyMessageIdsSchema = Schema.Struct({
  telegram: Schema.optionalKey(Schema.String),
  app: Schema.optionalKey(Schema.String),
});

const sharedFields = {
  pendingApprovalId: Schema.String,
  turnEventId: Schema.String,
  toolCallId: Schema.String,
  fromFileText: Schema.Boolean,
  trustLevel: Schema.Literals(trustLevels),
  state: Schema.Literals(pendingApprovalStates),
  createdAt: Schema.String,
  expiresAt: Schema.String,
  channel: ChannelNameSchema,
  channelMessageId: Schema.NullOr(Schema.String),
  copyMessageIds: Schema.NullOr(Schema.fromJsonString(CopyMessageIdsSchema)),
  reminderMessageIds: Schema.NullOr(
    Schema.fromJsonString(CopyMessageIdsSchema)
  ),
  answeredChannel: Schema.NullOr(ChannelNameSchema),
  result: Schema.NullOr(Schema.String),
  reviewerReason: Schema.NullOr(Schema.String),
  origin: Schema.fromJsonString(ApprovalOriginSchema),
  recordIds: Schema.Array(Schema.String),
};

export const CallApprovalSchema = Schema.Struct({
  ...sharedFields,
  kind: Schema.Literals(callApprovalKinds),
  toolName: Schema.String,
  frozenInput: Schema.fromJsonString(Schema.Unknown),
  summary: Schema.String,
  shortLine: Schema.NullOr(Schema.String),
  ownerSummary: Schema.NullOr(Schema.String),
  ownerDetails: Schema.NullOr(Schema.String),
  answerLabels: Schema.NullOr(Schema.fromJsonString(AnswerLabelsSchema)),
  expectedFingerprint: Schema.NullOr(Schema.String),
  targetFingerprint: Schema.NullOr(Schema.String),
  callClass: Schema.NullOr(Schema.Literals(callClasses)),
  grantKind: Schema.NullOr(Schema.String),
  grantTarget: Schema.NullOr(Schema.String),
  grantBounds: Schema.NullOr(Schema.String),
  serverQuestion: Schema.NullOr(Schema.fromJsonString(ServerQuestionSchema)),
  serverAnswer: Schema.NullOr(Schema.fromJsonString(ServerAnswerSchema)),
});

export type CallApproval = typeof CallApprovalSchema.Type;

export const ChoiceProposalSchema = Schema.Struct({
  ...sharedFields,
  kind: Schema.Literal("choice_proposal"),
  proposal: Schema.fromJsonString(ProposalOfferSchema),
  selectedChoice: Schema.NullOr(Schema.Int),
});

export type ChoiceProposal = typeof ChoiceProposalSchema.Type;

const BatchOfferSchema = Schema.Struct({
  choices: Schema.Array(ProposalChoiceSchema).check(
    Schema.isBetweenLength(1, 1)
  ),
});

export const BatchSchema = Schema.Struct({
  ...sharedFields,
  kind: Schema.Literal("batch"),
  proposal: Schema.fromJsonString(BatchOfferSchema),
  selectedChoice: Schema.NullOr(Schema.Int),
  lineSelection: Schema.NullOr(Schema.Int),
});

export type Batch = typeof BatchSchema.Type;

export type StoredActionsApproval = ChoiceProposal | Batch;

export const PendingApprovalSchema = Schema.Union([
  CallApprovalSchema,
  ChoiceProposalSchema,
  BatchSchema,
]);

export type PendingApproval = typeof PendingApprovalSchema.Type;

const decodeStoredApproval = Schema.decodeUnknownSync(PendingApprovalSchema);

const withCurrentActions = <Offer extends ProposalOffer>(offer: Offer) => ({
  ...offer,
  choices: offer.choices.map((choice) => ({
    ...choice,
    actions: choice.actions.map(withCurrentCall),
  })),
});

export const decodePendingApproval = (row: unknown): PendingApproval => {
  const approval = decodeStoredApproval(row);
  return holdsStoredActions(approval)
    ? { ...approval, proposal: withCurrentActions(approval.proposal) }
    : withCurrentCall(approval);
};

export const messageIdIn = (
  channel: ChannelName,
  approval: Pick<
    PendingApproval,
    "channel" | "channelMessageId" | "copyMessageIds"
  >
) =>
  approval.channel === channel && approval.channelMessageId !== null
    ? approval.channelMessageId
    : approval.copyMessageIds?.[channel];

export const channelsShowing = (
  approval: Pick<
    PendingApproval,
    "channel" | "channelMessageId" | "copyMessageIds"
  >
) =>
  channelNames.filter(
    (channel) => messageIdIn(channel, approval) !== undefined
  );

export const reminderMessagesOf = ({
  reminderMessageIds,
}: Pick<PendingApproval, "reminderMessageIds">) =>
  channelNames.flatMap((channel) => {
    const channelMessageId = reminderMessageIds?.[channel];
    return channelMessageId === undefined
      ? []
      : [{ channel, channelMessageId }];
  });

export const isBatch = <
  Approval extends { readonly kind: PendingApproval["kind"] },
>(
  approval: Approval
): approval is Extract<Approval, { readonly kind: "batch" }> =>
  approval.kind === "batch";

export const holdsStoredActions = <
  Approval extends { readonly kind: PendingApproval["kind"] },
>(
  approval: Approval
): approval is Extract<
  Approval,
  { readonly kind: "choice_proposal" | "batch" }
> => approval.kind === "choice_proposal" || approval.kind === "batch";

export const isChoiceProposal = <
  Approval extends { readonly kind: PendingApproval["kind"] },
>(
  approval: Approval
): approval is Extract<Approval, { readonly kind: "choice_proposal" }> =>
  approval.kind === "choice_proposal";

const endedRunStates: ReadonlySet<PendingApproval["state"]> = new Set([
  "executed",
  "failed",
  "unconfirmed",
  "asked",
]);

export const hasEndedRun = ({ state }: Pick<PendingApproval, "state">) =>
  endedRunStates.has(state);

export const isProposal = (approval: PendingApproval) =>
  isChoiceProposal(approval) ||
  (approval.kind === "approval" &&
    sideSessionRunThatDrafted(approval) !== undefined);

export const selectedChoiceOf = ({
  proposal,
  selectedChoice,
}: Pick<StoredActionsApproval, "proposal" | "selectedChoice">) =>
  selectedChoice === null ? undefined : proposal.choices[selectedChoice];

export const runsAction = (
  approval: StoredActionsApproval,
  actionIndex: number
) =>
  !isBatch(approval) ||
  approval.lineSelection === null ||
  selectsLine(approval.lineSelection, actionIndex);

export const withLineSelection = (
  approval: PendingApproval,
  lineSelection: number | undefined
): PendingApproval =>
  isBatch(approval) && lineSelection !== undefined
    ? { ...approval, lineSelection }
    : approval;

export const showsCodeCard = (approval: PendingApproval) =>
  isChoiceProposal(approval) && approval.proposal.cardText !== undefined;

export const toolNamesOf = (approval: PendingApproval) =>
  holdsStoredActions(approval)
    ? toolNamesOfOffer(approval.proposal)
    : [approval.toolName];

export const callNamesOf = (approval: PendingApproval) =>
  holdsStoredActions(approval)
    ? callNamesOfOffer(approval.proposal)
    : [storedCallNameOf(approval)];

export const approvalLineOf = (approval: PendingApproval) => {
  if (isBatch(approval)) {
    return batchSummaryOf(approval.proposal);
  }
  return isChoiceProposal(approval)
    ? proposalSummaryOf(approval.proposal)
    : approval.summary;
};

export interface ApprovedToolCall {
  readonly actionIndex: number;
  readonly callId: string;
  readonly toolName: string;
  readonly frozenInput: unknown;
  readonly expectedFingerprint: string | undefined;
  readonly targetFingerprint: string | undefined;
  readonly contentFingerprint: string | undefined;
  readonly ownerSummary: string | undefined;
}

export const approvedCallsOf = (
  approval: PendingApproval
): readonly ApprovedToolCall[] => {
  if (!holdsStoredActions(approval)) {
    const { pendingApprovalId, toolName, frozenInput } = approval;
    return [
      {
        actionIndex: 0,
        callId: pendingApprovalId,
        toolName,
        frozenInput,
        expectedFingerprint: approval.expectedFingerprint ?? undefined,
        targetFingerprint: approval.targetFingerprint ?? undefined,
        contentFingerprint: undefined,
        ownerSummary: approval.ownerSummary ?? undefined,
      },
    ];
  }
  const actions = selectedChoiceOf(approval)?.actions ?? [];
  const calls = actions.map((action, actionIndex) => ({
    actionIndex,
    callId: actionCallIdOf(approval.pendingApprovalId, actionIndex),
    toolName: action.toolName,
    frozenInput: action.frozenInput,
    expectedFingerprint: action.expectedFingerprint,
    targetFingerprint: action.targetFingerprint,
    contentFingerprint: action.contentFingerprint,
    ownerSummary: action.ownerSummary,
  }));
  return calls.filter(({ actionIndex }) => runsAction(approval, actionIndex));
};

const OpenedApprovalSchema = Schema.Union([
  CallApprovalSchema.mapFields((fields) => ({
    pendingApprovalId: fields.pendingApprovalId,
    kind: fields.kind,
    toolName: fields.toolName,
    serverQuestion: fields.serverQuestion,
  })),
  ChoiceProposalSchema.mapFields((fields) => ({
    pendingApprovalId: fields.pendingApprovalId,
    kind: fields.kind,
    proposal: fields.proposal,
  })),
  BatchSchema.mapFields((fields) => ({
    pendingApprovalId: fields.pendingApprovalId,
    kind: fields.kind,
    proposal: fields.proposal,
  })),
]);

export const decodeOpenedApproval =
  Schema.decodeUnknownSync(OpenedApprovalSchema);

export type OpenedApproval = typeof OpenedApprovalSchema.Type;
