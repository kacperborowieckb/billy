import type { OwnerProofEdgePath } from "@repo/contracts/owner-proof";
import type { ShownBatchLine } from "@repo/contracts/transcript";
import { Context } from "effect";
import type { Effect } from "effect";

import type { ChannelName } from "./channel-name.ts";
import type { TypingNotShown } from "./typing-not-shown.ts";
import type { ShownUndoOffer } from "./undo-offer.ts";

export interface OutgoingMessage {
  readonly conversationId: string;
  readonly inReplyTo?: string;
  readonly text: string;
  readonly undoOffers?: readonly ShownUndoOffer[];
  readonly asksAboutPageId?: string;
}

export interface ShownServerQuestion {
  readonly line: string;
  readonly choiceLabels: readonly string[];
}

export interface ShownProposal {
  readonly choiceLabels: readonly string[];
  readonly offersReject: boolean;
  readonly offersDetails: boolean;
}

export interface ShownAnswerLabels {
  readonly approve: string;
  readonly reject: string;
}

export interface ApprovalRequest {
  readonly pendingApprovalId: string;
  readonly summary: string;
  readonly codeSummary?: string;
  readonly answerLabels?: ShownAnswerLabels;
  readonly alwaysFor?: string;
  readonly reviewerReason?: string;
  readonly serverQuestion?: ShownServerQuestion;
  readonly proposal?: ShownProposal;
  readonly isBatch?: true;
  readonly batchLines?: readonly ShownBatchLine[];
}

export interface ApprovalMessage {
  readonly pendingApprovalId: string;
  readonly channelMessageId: string;
}

export interface MessageCopy {
  readonly channel: ChannelName;
  readonly channelMessageId: string;
}

export interface ConfirmedPart {
  readonly channelMessageId: string;
  readonly text: string;
}

export interface FailedDelivery {
  readonly _tag: "Failed";
  readonly reason: string;
  readonly httpStatus?: number | undefined;
  readonly mayBeInChat?: true | undefined;
  readonly confirmedPart?: ConfirmedPart | undefined;
}

export type ApprovalDelivery =
  | {
      readonly _tag: "Confirmed";
      readonly channelMessageId: string;
      readonly earlierChannelMessageIds?: readonly string[];
      readonly approvalMessages: readonly ApprovalMessage[];
      readonly copy?: MessageCopy;
      readonly undoMessages?: readonly MessageCopy[];
    }
  | FailedDelivery;

export interface OutgoingApprovalMessage {
  readonly conversationId: string;
  readonly inReplyTo?: string;
  readonly text: string;
  readonly undoOffers?: readonly ShownUndoOffer[];
  readonly approvals: readonly [ApprovalRequest, ...ApprovalRequest[]];
}

export interface ShownApproval extends ApprovalRequest {
  readonly channelMessageId: string;
  readonly status?: string;
}

export interface ApprovalMessageEdit {
  readonly conversationId: string;
  readonly channelMessageId: string;
  readonly turnApprovals: readonly ShownApproval[];
}

export interface UndoMessageEdit {
  readonly conversationId: string;
  readonly channelMessageId: string;
  readonly text: string;
  readonly undoOffers: readonly ShownUndoOffer[];
}

export interface LineSelectionEdit {
  readonly conversationId: string;
  readonly channelMessageId: string;
  readonly pendingApprovalId: string;
  readonly lineCount: number;
  readonly lineSelection?: number | undefined;
}

export interface ApprovalPressAnswer {
  readonly pressId: string;
  readonly notice?: string;
}

export interface OutgoingDocument {
  readonly conversationId: string;
  readonly filename: string;
  readonly text: string;
}

export interface OutgoingFile {
  readonly conversationId: string;
  readonly fileId: string;
  readonly filename: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

export interface OutgoingPicture {
  readonly conversationId: string;
  readonly fileId: string;
  readonly name: string;
  readonly caption: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

export const mostAlbumPictures = 10;

export type OutgoingAlbum = readonly [
  OutgoingPicture,
  OutgoingPicture,
  ...OutgoingPicture[],
];

export interface OutgoingPageCard {
  readonly conversationId: string;
  readonly pageId: string;
  readonly name: string;
  readonly picture?: Pick<OutgoingPicture, "bytes" | "fileId" | "mediaType">;
}

export interface OutgoingOwnerProofLink {
  readonly conversationId: string;
  readonly text: string;
  readonly label: string;
  readonly edgePath: OwnerProofEdgePath;
}

export interface OutgoingReaction {
  readonly conversationId: string;
  readonly channelMessageId: string;
  readonly emoji: string;
}

export type Delivery =
  | {
      readonly _tag: "Confirmed";
      readonly channelMessageId: string;
      readonly earlierChannelMessageIds?: readonly string[];
      readonly undoMessages?: readonly MessageCopy[];
    }
  | FailedDelivery;

export type ReactionDelivery =
  | Delivery
  | {
      readonly _tag: "Unconfirmed";
      readonly reason: string;
      readonly httpStatus?: number | undefined;
    };

export class Channel extends Context.Service<
  Channel,
  {
    readonly name: ChannelName;
    readonly send: (message: OutgoingMessage) => Effect.Effect<Delivery>;
    readonly sendWithApprovals: (
      message: OutgoingApprovalMessage
    ) => Effect.Effect<ApprovalDelivery>;
    readonly editApprovalMessage: (
      edit: ApprovalMessageEdit
    ) => Effect.Effect<Delivery>;
    readonly editUndoMessage: (
      edit: UndoMessageEdit
    ) => Effect.Effect<Delivery>;
    readonly showLineSelection: (
      edit: LineSelectionEdit
    ) => Effect.Effect<Delivery>;
    readonly sendDocument: (
      document: OutgoingDocument
    ) => Effect.Effect<Delivery>;
    readonly sendFile: (file: OutgoingFile) => Effect.Effect<Delivery>;
    readonly sendPicture: (picture: OutgoingPicture) => Effect.Effect<Delivery>;
    readonly sendAlbum: (album: OutgoingAlbum) => Effect.Effect<Delivery>;
    readonly sendPageCard: (card: OutgoingPageCard) => Effect.Effect<Delivery>;
    readonly sendOwnerProofLink: (
      link: OutgoingOwnerProofLink
    ) => Effect.Effect<Delivery>;
    readonly showsOwnerProofLinks: boolean;
    readonly answerPress: (answer: ApprovalPressAnswer) => Effect.Effect<void>;
    readonly react: (
      reaction: OutgoingReaction
    ) => Effect.Effect<ReactionDelivery>;
    readonly allowedReaction: (emoji: string) => string | undefined;
    readonly reactionChoices: readonly string[];
    readonly showTyping: (
      conversationId: string
    ) => Effect.Effect<void, TypingNotShown>;
  }
>()("Channel") {}
